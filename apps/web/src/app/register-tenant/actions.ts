"use server";

import { redirect } from "next/navigation";

import { Prisma, prisma } from "@hotel-pms/db";

import { hashPassword } from "@/lib/passwords";

import { mapP2002ToFieldErrors } from "./map-p2002";
import {
  fieldErrorsFromZod,
  registerTenantSchema,
  type RegisterTenantErrorKey,
  type RegisterTenantFieldErrors,
} from "./validation";

/**
 * Hotel PMS — Server Action для `/register-tenant` (tasks 2.8 + 2.9).
 *
 * 2.8 (выполнено): валидация полей формы (Req 1.5/1.6/11.1) и
 * предварительная проверка занятости slug/email (Req 11.3).
 *
 * 2.9 (эта задача): атомарное создание тенанта и первого
 * `HOTEL_OWNER` в одной транзакции с записью `AuditLog` события
 * `TENANT_CREATE` (Req 11.2). Все пять флагов Setup_Progress
 * (`setupHotelProfile`, `setupRoomTypes`, `setupRooms`,
 * `setupBaseRatePlan`, `setupStaffUsers`) ложатся в `false`
 * благодаря `@default(false)` в `schema.prisma` модели `Tenant`
 * (Req 18.1, 18.2). Tenant.defaultLocale, timezone и currency
 * также инициализируются schema-дефолтами (`ru` / `Asia/Almaty` /
 * `KZT`) — корректировка идёт на шаге `HOTEL_PROFILE` визарда.
 *
 * Tenant — глобальная таблица (RLS не применяется, см. design.md
 * §4.4); поэтому используем `prisma` напрямую. Это корректно: до
 * успешного завершения транзакции у нас просто нет `tenantId`,
 * под который мог бы стоять `app.current_tenant_id`.
 *
 * Защита от гонки между pre-check и insert — `P2002` mapping
 * через `mapP2002ToFieldErrors`: если за время между проверкой
 * `findUnique` и `tx.tenant.create` другой запрос успел занять
 * slug, Postgres вернёт unique violation на индекс
 * `Tenant_slug_key` или `User_email_tenantId_key`, и мы превратим
 * это в тот же локализованный ключ ошибки, что и pre-check.
 *
 * NEXT_REDIRECT. На успехе вызываем `redirect(\`/${slug}/onboarding\`)`,
 * который бросает специальное исключение Next.js. Поэтому redirect
 * стоит ВНЕ try/catch вокруг транзакции — иначе catch проглотит сигнал
 * и пользователь останется на `/register-tenant`. Внутри try ловим
 * только `Prisma.PrismaClientKnownRequestError` и общий `Error`.
 */

/**
 * Дискриминированный результат Server Action для `useFormState`.
 *
 *   - `undefined`                  — начальное состояние формы.
 *   - `{ ok: false, fieldErrors }` — ошибки полей; UI рендерит их под
 *                                    соответствующими input'ами.
 *   - `{ ok: false, formError }`   — общая ошибка формы (нежданный
 *                                    сбой Prisma).
 *   - `{ ok: true, pending: true }` — резервируется для совместимости
 *                                    с тестами 2.8: в нормальном
 *                                    исполнении 2.9 успешная ветка
 *                                    завершается `redirect()` и эта
 *                                    форма результата практически
 *                                    недостижима.
 */
export type RegisterTenantState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: RegisterTenantFieldErrors;
      readonly formError?: RegisterTenantErrorKey;
    }
  | { readonly ok: true; readonly pending: true };

/**
 * Извлекает разумное значение `User.fullName` из email-локалпарт.
 *
 * Форма регистрации (Req 11.1) собирает только 4 поля и не содержит
 * полного имени, но `User.fullName` помечен NOT NULL VARCHAR(200) в
 * `schema.prisma`. Использовать пустую строку нежелательно: в журнале
 * аудита и в UI выпадет «безымянный пользователь». Локалпарт email —
 * лучшее доступное приближение и легко перезаписывается на профиле
 * пользователя после первого входа.
 */
function deriveFullNameFromEmail(email: string): string {
  const at = email.indexOf("@");
  const local = at > 0 ? email.slice(0, at) : email;
  return local.slice(0, 200);
}

export async function registerTenantAction(
  _prev: RegisterTenantState,
  formData: FormData,
): Promise<RegisterTenantState> {
  const parsed = registerTenantSchema.safeParse({
    hotelName: formData.get("hotelName"),
    hotelSlug: formData.get("hotelSlug"),
    ownerEmail: formData.get("ownerEmail"),
    ownerPassword: formData.get("ownerPassword"),
  });

  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const { hotelName, hotelSlug, ownerEmail, ownerPassword } = parsed.data;

  // Pre-check занятости slug и email параллельно. Параллелизм обоснован:
  // оба запроса независимы, общий latency = max() вместо sum().
  let preCheckErrors: RegisterTenantFieldErrors = {};
  try {
    const [existingTenant, existingUser] = await Promise.all([
      prisma.tenant.findUnique({
        where: { slug: hotelSlug },
        select: { id: true },
      }),
      // User.email уникален per-tenant (`@@unique([email, tenantId])`),
      // но Req 11.3 формулирует жёстче — отказ при любом уже
      // зарегистрированном email. Гоняем глобальный `findFirst`.
      prisma.user.findFirst({
        where: { email: ownerEmail },
        select: { id: true },
      }),
    ]);
    if (existingTenant) {
      preCheckErrors = {
        ...preCheckErrors,
        hotelSlug: "errors.tenant.slugTaken",
      };
    }
    if (existingUser) {
      preCheckErrors = {
        ...preCheckErrors,
        ownerEmail: "errors.tenant.emailTaken",
      };
    }
  } catch (err) {
    console.error("[register-tenant] uniqueness check failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.tenant.unknown",
    };
  }

  if (Object.keys(preCheckErrors).length > 0) {
    return { ok: false, fieldErrors: preCheckErrors };
  }

  // === task 2.9: атомарное создание Tenant + первого HOTEL_OWNER + AuditLog ===
  //
  // Pre-check выше отсёк типичный happy-path-конфликт. Транзакция
  // ниже закрывает гонку pre-check ↔ insert: одновременная попытка
  // другой регистрации на тот же slug или email уронится в P2002 на
  // unique-индексе — мы это переведём обратно в локализованный ключ
  // ошибки, идентичный pre-check, чтобы UI выглядел одинаково.
  //
  // Хеш пароля считаем ВНЕ транзакции (bcrypt cost 12 — это ~150-250
  // ms CPU): держать транзакцию открытой на это время — выедать пул
  // соединений на пустом месте.
  const passwordHash = await hashPassword(ownerPassword);
  const fullName = deriveFullNameFromEmail(ownerEmail);

  let createdSlug: string;
  try {
    const result = await prisma.$transaction(async (tx) => {
      // Tenant: НЕ передаём поля Setup_Progress — schema-дефолты в
      // schema.prisma уже выставляют все пять флагов в `false`
      // (Req 18.1, 18.2). То же касается defaultLocale=ru,
      // timezone='Asia/Almaty', currency='KZT' (Req 12.5, 12.11).
      const tenant = await tx.tenant.create({
        data: {
          slug: hotelSlug,
          name: hotelName,
          contactEmail: ownerEmail,
        },
        select: { id: true, slug: true },
      });

      const user = await tx.user.create({
        data: {
          tenantId: tenant.id,
          email: ownerEmail,
          passwordHash,
          role: "HOTEL_OWNER",
          fullName,
          // preferredLocale, preferredTheme, isActive — schema-дефолты.
        },
        select: { id: true },
      });

      // AuditLog в той же транзакции (Req 13.3, 13.4). На этапе
      // создания тенанта `userId = 'SYSTEM'` уместен: пользователь
      // только что заведён и ещё не аутентифицирован, а Req 13.2
      // допускает строковое значение `'SYSTEM'` для системных
      // событий. `entityType = 'Tenant'`, `entityId = tenant.id` —
      // даёт ровную сортировку для будущего аудит-вьюера (task 13).
      // `outcome = SUCCESS` — мы внутри успешной ветки транзакции;
      // если какой-либо create выше упал, сюда не дойдём, и
      // транзакция откатится целиком (Req 13.4).
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: "SYSTEM",
          eventType: "TENANT_CREATE",
          entityType: "Tenant",
          entityId: tenant.id,
          outcome: "SUCCESS",
          payload: {
            slug: tenant.slug,
            ownerUserId: user.id,
            // Полезный snapshot для аудита. Email НЕ маскируем:
            // это запись о системе, доступная только HOTEL_OWNER
            // данного тенанта (Req 13.5), и здесь она нужна
            // целиком для расследований.
            ownerEmail,
          },
        },
      });

      return { slug: tenant.slug };
    });
    createdSlug = result.slug;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      const fieldErrors = mapP2002ToFieldErrors(err);
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, fieldErrors };
      }
    }
    console.error("[register-tenant] tenant creation failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.tenant.unknown",
    };
  }

  // На успехе ведём пользователя на Onboarding_Wizard (design.md §11
  // и Req 18.3 — при первом входе HOTEL_OWNER со всеми флагами=false
  // открывается визард). `redirect` бросает NEXT_REDIRECT, поэтому
  // вызывается ВНЕ try/catch выше; код после него недостижим.
  redirect(`/${createdSlug}/onboarding`);
}
