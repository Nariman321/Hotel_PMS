/**
 * Hotel PMS — validation, error keys, и резерв i18n для Server Actions
 * Room (task 3.2).
 *
 * Чистый модуль БЕЗ runtime-зависимостей на Next.js, Prisma, NextAuth и
 * `server-only`: импортируется одинаково корректно из:
 *   - Server Actions (`actions.ts`, Node runtime, Prisma);
 *   - будущего UI (task 3.6, рендер ошибок под input'ами);
 *   - vitest-тестов в обычном Node-окружении.
 *
 * Покрываемые требования:
 *   - Req 3.5   — HOTEL_OWNER создаёт/редактирует/удаляет Room
 *                 внутри своего тенанта.
 *   - Req 3.6   — атрибуты Room:
 *                 * `number` — 1..10 символов (`VarChar(10)` в schema.prisma);
 *                 * `roomTypeId` — UUID, ссылается на active Room_Type
 *                   того же тенанта (FK + soft-delete check);
 *                 * `floor`  — целое число в диапазоне −5..200;
 *                 * `housekeepingStatus` — устанавливается сервером на
 *                   `CLEAN` при create, не принимается из формы.
 *   - Req 3.7   — уникальность `number` в пределах тенанта (partial
 *                 unique index `Room_tenantId_number_active_key` среди
 *                 active rows; нарушение → P2002, мапится на numberTaken).
 *   - Req 3.8   — при создании Room `housekeepingStatus = CLEAN` (Req 3.8).
 *   - Req 3.9   — невалидный атрибут отклоняется БЕЗ изменения состояния.
 *   - Req 3.11  — попытка удалить Room, на который ссылается активное
 *                 Reservation (`BOOKED` или `CHECKED_IN`), отклоняется
 *                 локализованной ошибкой.
 *   - Req 12.13 — fallback на ru для отсутствующих переводов.
 *
 * Локализация. Полноценный next-intl подключается отдельной задачей 12.8;
 * до этого момента держим резервную таблицу `ROOM_MESSAGES` — ключи
 * совпадают с теми, что попадут в `messages/{ru,kk,en}.json`.
 */

import type { Locale } from "@hotel-pms/shared";
import { z } from "zod";

/**
 * Длина `Room.number` (Req 3.6): «от 1 до 10 символов». В schema.prisma
 * колонка имеет тип `VarChar(10)` — это hard upper-bound; нарушение
 * обнулит запись на уровне БД.
 */
export const ROOM_NUMBER_MIN = 1;
export const ROOM_NUMBER_MAX = 10;

/**
 * `number` принимает любой printable ASCII (`0x20`..`0x7E`).
 * Req 3.6 не задаёт фиксированный алфавит, но реальные кейсы такие:
 * `"101"`, `"203"`, `"B-204"`, `"12A"`, `"Suite-1"`. Запрещаем
 * управляющие символы и не-ASCII (кириллицу), чтобы избежать визуальной
 * двусмысленности похожих глифов и проблем с экспортом в CSV/PDF.
 *
 * Trim делаем ДО regex и `.min/.max`, чтобы пользовательский пробел
 * вокруг номера не учитывался в длине и не превращался во внутренний
 * пробел (regex по-прежнему допускает внутренние пробелы, например
 * `"Suite 1"`).
 */
export const ROOM_NUMBER_REGEX = /^[\x20-\x7E]+$/;

/** Диапазон `floor` (Req 3.6): целое число от −5 до 200. */
export const ROOM_FLOOR_MIN = -5;
export const ROOM_FLOOR_MAX = 200;

/**
 * Initial Housekeeping_Status для нового Room (Req 3.8). Не принимается
 * из формы — сервер выставляет его сам.
 */
export const ROOM_INITIAL_HOUSEKEEPING_STATUS = "CLEAN" as const;

/**
 * Zod-схема `Room.number` (Req 3.6, 3.9):
 *   - `.trim()` до длины/regex (краевые пробелы — не часть номера);
 *   - длина 1..10 символов;
 *   - алфавит printable ASCII (`\x20-\x7E`).
 */
export const roomNumberSchema = z
  .string()
  .trim()
  .min(ROOM_NUMBER_MIN)
  .max(ROOM_NUMBER_MAX)
  .regex(ROOM_NUMBER_REGEX);

/**
 * Zod-схема `Room.floor` (Req 3.6): целое число −5..200 включительно.
 *
 * `.int()` отрезает дробные значения (например, `1.5`) с понятным
 * issue-кодом, чтобы `fieldErrorsFromZod` смог промапить путь
 * `["floor"]` в `floor: floorInvalid`.
 */
export const roomFloorSchema = z
  .number()
  .int()
  .min(ROOM_FLOOR_MIN)
  .max(ROOM_FLOOR_MAX);

/** Zod-схема `Room.roomTypeId` — UUID v1..v5 (формат), Req 3.6. */
export const roomTypeIdSchema = z.string().uuid();

/**
 * Базовая форма Room без id — общая часть create/update.
 *
 * Жёстко `.strict()` не ставим: zod по умолчанию игнорирует unknown
 * поля, что упрощает миграции UI (новое поле в форме без падения
 * Server Action). Все известные поля обязательны.
 */
const roomBaseShape = z.object({
  number: roomNumberSchema,
  roomTypeId: roomTypeIdSchema,
  floor: roomFloorSchema,
});

export const createRoomSchema = roomBaseShape;
export type CreateRoomInput = z.infer<typeof createRoomSchema>;

/**
 * Update — добавляем id (UUID). Бизнес-правила те же, что у create;
 * tenant-context приходит через RLS (`withTenant`) и не валидируется
 * на уровне формы. `housekeepingStatus` в update не принимается:
 * переход статусов выполняется отдельным экшеном housekeeping (фаза 7).
 */
export const updateRoomSchema = roomBaseShape.extend({
  id: z.string().uuid(),
});
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;

/**
 * Поля формы Room. Перечисление закрытое — `fieldErrorsFromZod`
 * игнорирует issues по любым другим путям, чтобы UI не получал ключи,
 * для которых нет input'а.
 */
export type RoomField = "number" | "roomTypeId" | "floor";

/** Закрытый набор i18n-ключей ошибок Room (Req 3.9, 3.11, 11.5, 12.13). */
export type RoomErrorKey =
  | "errors.room.numberInvalid"
  | "errors.room.numberTaken"
  | "errors.room.roomTypeInvalid"
  | "errors.room.roomTypeNotFound"
  | "errors.room.floorInvalid"
  | "errors.room.referencedByReservation"
  | "errors.room.roomLimitReached"
  | "errors.room.notFound"
  | "errors.room.unknown";

export type RoomFieldErrors = Partial<Record<RoomField, RoomErrorKey>>;

/** Резерв на ru для отсутствующих переводов (Req 12.13). */
export const ROOM_FALLBACK_LOCALE: Locale = "ru";

const ROOM_MESSAGES: Readonly<
  Record<RoomErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.room.numberInvalid": {
    ru: `Номер комнаты должен содержать от ${ROOM_NUMBER_MIN} до ${ROOM_NUMBER_MAX} символов: только латинские буквы, цифры и распространённые знаки препинания.`,
    kk: `Бөлме нөмірі ${ROOM_NUMBER_MIN}–${ROOM_NUMBER_MAX} таңбадан тұруы керек: тек латын әріптері, сандар және әдеттегі тыныс белгілері.`,
    en: `Room number must contain ${ROOM_NUMBER_MIN}–${ROOM_NUMBER_MAX} characters: Latin letters, digits, and common punctuation only.`,
  },
  "errors.room.numberTaken": {
    ru: "Номер с таким значением уже существует в отеле. Выберите другой номер.",
    kk: "Мұндай мәні бар бөлме қонақүйде бұрыннан бар. Басқа нөмірді таңдаңыз.",
    en: "A room with this number already exists in the hotel. Choose a different number.",
  },
  "errors.room.roomTypeInvalid": {
    ru: "Выберите категорию номера из списка.",
    kk: "Тізімнен бөлме санатын таңдаңыз.",
    en: "Choose a room type from the list.",
  },
  "errors.room.roomTypeNotFound": {
    ru: "Категория номера не найдена или удалена. Обновите список и выберите другую категорию.",
    kk: "Бөлме санаты табылмады немесе жойылған. Тізімді жаңартып, басқа санатты таңдаңыз.",
    en: "Room type not found or deleted. Refresh the list and choose another room type.",
  },
  "errors.room.floorInvalid": {
    ru: `Этаж должен быть целым числом от ${ROOM_FLOOR_MIN} до ${ROOM_FLOOR_MAX}.`,
    kk: `Қабат ${ROOM_FLOOR_MIN}–${ROOM_FLOOR_MAX} аралығындағы бүтін сан болуы керек.`,
    en: `Floor must be an integer between ${ROOM_FLOOR_MIN} and ${ROOM_FLOOR_MAX}.`,
  },
  "errors.room.referencedByReservation": {
    ru: "Невозможно удалить номер: на него ссылается активное бронирование (BOOKED или CHECKED_IN). Дождитесь выселения или отмените бронирование и попробуйте снова.",
    kk: "Бөлмені жою мүмкін емес: оған белсенді брондау (BOOKED немесе CHECKED_IN) сілтеме жасайды. Қонақ шыққанын күтіңіз немесе брондауды болдырмай, қайталап көріңіз.",
    en: "Cannot delete the room: an active reservation references it (BOOKED or CHECKED_IN). Wait for check-out or cancel the reservation and try again.",
  },
  "errors.room.roomLimitReached": {
    ru: "Достигнут лимит номеров вашего тарифного плана. Чтобы добавить больше номеров, перейдите на план с более высоким лимитом.",
    kk: "Тарифтік жоспарыңыздың бөлме шегіне жеттіңіз. Көбірек бөлме қосу үшін шегі жоғары жоспарға ауысыңыз.",
    en: "Your subscription plan's room limit has been reached. Upgrade to a plan with a higher limit to add more rooms.",
  },
  "errors.room.notFound": {
    ru: "Номер не найден или уже удалён.",
    kk: "Бөлме табылмады немесе жойылған.",
    en: "Room not found or already deleted.",
  },
  "errors.room.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

/**
 * Локализует ключ ошибки Room. Неизвестный ключ или язык падают в
 * резерв на ru (Req 12.13). Сам ключ как «raw» наружу не отдаём.
 */
export function localizeRoomError(
  key: RoomErrorKey,
  locale: Locale = ROOM_FALLBACK_LOCALE,
): string {
  const entry = ROOM_MESSAGES[key];
  if (!entry) {
    return ROOM_MESSAGES["errors.room.unknown"][ROOM_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[ROOM_FALLBACK_LOCALE];
}

/**
 * Сопоставление путей zod-issue → пар (`field`, `key`).
 * Закрытый список:
 *   - `number`     → numberInvalid
 *   - `roomTypeId` → roomTypeInvalid
 *   - `floor`      → floorInvalid
 *
 * Любой нераспознанный путь молча игнорируется, чтобы UI не показывал
 * ошибки по полям, которых на форме нет (например, `id` в update —
 * туда вешаются form-level ошибки, см. `actions.ts`).
 */
function pathToFieldAndKey(
  path: ReadonlyArray<string | number>,
): { field: RoomField; key: RoomErrorKey } | null {
  const head = path[0];
  if (head === "number") {
    return { field: "number", key: "errors.room.numberInvalid" };
  }
  if (head === "roomTypeId") {
    return { field: "roomTypeId", key: "errors.room.roomTypeInvalid" };
  }
  if (head === "floor") {
    return { field: "floor", key: "errors.room.floorInvalid" };
  }
  return null;
}

/**
 * Преобразует `ZodError` в `RoomFieldErrors`. Повторные issue по
 * одному полю схлопываются в одну запись (первый wins) — UI не должен
 * показывать несколько красных плашек под одним input'ом.
 */
export function fieldErrorsFromZod(error: z.ZodError): RoomFieldErrors {
  const errors: RoomFieldErrors = {};
  for (const issue of error.issues) {
    const mapped = pathToFieldAndKey(issue.path);
    if (!mapped) {
      continue;
    }
    if (errors[mapped.field] !== undefined) {
      continue;
    }
    errors[mapped.field] = mapped.key;
  }
  return errors;
}

/**
 * Helper: распарсить FormData/JSON-вход в плоскую структуру, которая
 * подходит под `createRoomSchema`. Используется самим Server Action
 * перед `safeParse`. Тестируется отдельно.
 *
 * Принимаем как FormData (форма shadcn/ui), так и обычный объект
 * (для unit/integration тестов и программного вызова).
 */
export interface RawRoomInput {
  readonly id?: unknown;
  readonly number?: unknown;
  readonly roomTypeId?: unknown;
  readonly floor?: unknown;
}

/**
 * Приводит плоский input формы к форме, которую ожидает schema.
 *
 *   - `number` остаётся строкой (zod сделает trim/regex);
 *   - `floor` приходит из FormData как строка → преобразуем к числу;
 *     пустую/нечисловую строку нормализуем к NaN, чтобы schema выдала
 *     `floorInvalid`, а не невнятное «Expected number, received string».
 *   - `roomTypeId` остаётся строкой (zod проверит формат UUID).
 */
export function shapeRoomInput(raw: RawRoomInput): {
  number: unknown;
  roomTypeId: unknown;
  floor: unknown;
} {
  let floor: unknown = raw.floor;
  if (typeof floor === "string") {
    const trimmed = floor.trim();
    floor = trimmed === "" ? Number.NaN : Number(trimmed);
  }

  return {
    number: raw.number,
    roomTypeId: raw.roomTypeId,
    floor,
  };
}

/**
 * Извлекает значение поля из FormData и приводит к строке. Возвращает
 * `undefined`, если поле отсутствует (а не пустую строку), чтобы
 * схема могла различать «не задано» и «явно пустая строка».
 */
function fieldFromFormData(form: FormData, name: string): string | undefined {
  const raw = form.get(name);
  if (raw === null) {
    return undefined;
  }
  if (typeof raw === "string") {
    return raw;
  }
  // На форме могут быть File-инпуты; для Room это нерелевантно,
  // но для безопасности явно отсекаем.
  return undefined;
}

/** Парсит FormData в `RawRoomInput`. */
export function rawRoomFromFormData(form: FormData): RawRoomInput {
  return {
    id: fieldFromFormData(form, "id"),
    number: fieldFromFormData(form, "number"),
    roomTypeId: fieldFromFormData(form, "roomTypeId"),
    floor: fieldFromFormData(form, "floor"),
  };
}
