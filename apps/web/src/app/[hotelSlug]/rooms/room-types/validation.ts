/**
 * Hotel PMS — validation, error keys, и резерв i18n для Server Actions
 * Room_Type (task 3.1).
 *
 * Чистый модуль БЕЗ runtime-зависимостей на Next.js, Prisma, NextAuth и
 * `server-only`: импортируется одинаково корректно из:
 *   - Server Actions (`actions.ts`, Node runtime, Prisma);
 *   - будущего UI (task 3.6, рендер ошибок под input'ами);
 *   - vitest-тестов в обычном Node-окружении.
 *
 * Покрываемые требования:
 *   - Req 3.1   — HOTEL_OWNER создаёт/редактирует/удаляет Room_Type
 *                 внутри своего тенанта.
 *   - Req 3.2   — атрибуты Room_Type:
 *                 * `code`            — `[A-Z0-9_]{1,32}` (заглавные
 *                                       латинские, цифры, `_`);
 *                 * `name.{ru,kk,en}` — до 100 символов;
 *                 * `description.{ru,kk,en}` — до 500 символов (опц.);
 *                 * `baseCapacity`    — 1..10;
 *                 * `bedType`         — enum BedType.
 *   - Req 3.3   — уникальность code в пределах тенанта (partial unique
 *                 index `RoomType_tenantId_code_active_key` среди
 *                 active rows; нарушение — P2002, мапится на codeTaken).
 *   - Req 3.4   — название на ru обязательно, fallback на ru при выводе.
 *   - Req 3.9   — невалидный атрибут возвращает локализованную ошибку
 *                 БЕЗ изменения состояния.
 *   - Req 3.10  — попытка удалить Room_Type с активной ссылкой Room
 *                 отклоняется (`referencedByRoom`).
 *   - Req 12.13 — fallback на ru для отсутствующих переводов.
 *
 * Локализация. Полноценный next-intl подключается отдельной задачей 12.8;
 * до этого момента держим резервную таблицу `ROOM_TYPE_MESSAGES` —
 * ключи совпадают с теми, что попадут в `messages/{ru,kk,en}.json`.
 */

import { localeSchema, type Locale } from "@hotel-pms/shared";
import { z } from "zod";

/** Длина и формат `code` Room_Type (Req 3.2). */
export const ROOM_TYPE_CODE_MIN = 1;
export const ROOM_TYPE_CODE_MAX = 32;
/**
 * `code` — заглавные латинские, цифры, символ `_`. Длина учитывается
 * `.min`/`.max`, регексу хватает алфавита. Это не «1–32 ASCII» в широком
 * смысле, а более узкое подмножество, явно прописанное в Req 3.2:
 * требование к ASCII-printable является lower-bound, фактический
 * допустимый набор — `[A-Z0-9_]`.
 */
export const ROOM_TYPE_CODE_REGEX = /^[A-Z0-9_]+$/;

/** Длина переводов (Req 3.2). */
export const ROOM_TYPE_NAME_MAX = 100;
export const ROOM_TYPE_DESCRIPTION_MAX = 500;

/** Диапазон `baseCapacity` (Req 3.2). */
export const ROOM_TYPE_CAPACITY_MIN = 1;
export const ROOM_TYPE_CAPACITY_MAX = 10;

/** Enum `BedType` из `schema.prisma` (Req 3.2). */
export const ROOM_TYPE_BED_TYPES = [
  "SINGLE",
  "DOUBLE",
  "TWIN",
  "KING",
  "QUEEN",
  "BUNK",
  "SOFA",
] as const satisfies readonly string[];
export type RoomTypeBedType = (typeof ROOM_TYPE_BED_TYPES)[number];
export const bedTypeSchema = z.enum(ROOM_TYPE_BED_TYPES);

/**
 * Имя на одном языке. Re-используется в name (обяз. ru) и description
 * (опц.). Принимает `null`/`undefined`/`""` и нормализует к `undefined`,
 * чтобы запись `nameKk: ""` в БД не превратилась в пустую строку и не
 * сломала fallback на ru (Req 3.4).
 *
 * Trim сделан до `.min/.max`: фронт может прислать строку с краевыми
 * пробелами, и мы не должны их учитывать в длине.
 */
function localizedString(maxLen: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== "string") {
        return undefined;
      }
      const trimmed = v.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    })
    .pipe(z.string().min(1).max(maxLen).optional());
}

/**
 * Карта локализованных строк `{ ru, kk, en }`. Все ключи опциональны на
 * уровне zod (валидируется индивидуально), а cross-field правило
 * «ru обязателен» вешается отдельно через `.refine` на родительской
 * схеме — так пользователь видит ошибку «введите название на русском»
 * именно в поле `nameRu`, а не общую ошибку формы.
 */
const localizedNameMap = z
  .object({
    ru: localizedString(ROOM_TYPE_NAME_MAX),
    kk: localizedString(ROOM_TYPE_NAME_MAX),
    en: localizedString(ROOM_TYPE_NAME_MAX),
  })
  .strict();

const localizedDescriptionMap = z
  .object({
    ru: localizedString(ROOM_TYPE_DESCRIPTION_MAX),
    kk: localizedString(ROOM_TYPE_DESCRIPTION_MAX),
    en: localizedString(ROOM_TYPE_DESCRIPTION_MAX),
  })
  .strict();

/**
 * Zod-схема `code` (Req 3.2):
 *   - trim уберёт случайные пробелы вокруг кода;
 *   - длина 1..32;
 *   - алфавит `[A-Z0-9_]` (без приведения к верхнему регистру —
 *     если фронт прислал `std`, это явная ошибка пользователя, и мы
 *     возвращаем `codeInvalid`, а не молчаливо нормализуем).
 */
export const roomTypeCodeSchema = z
  .string()
  .trim()
  .min(ROOM_TYPE_CODE_MIN)
  .max(ROOM_TYPE_CODE_MAX)
  .regex(ROOM_TYPE_CODE_REGEX);

/** Заголовок-валидатор `baseCapacity` (Req 3.2). */
export const roomTypeCapacitySchema = z
  .number()
  .int()
  .min(ROOM_TYPE_CAPACITY_MIN)
  .max(ROOM_TYPE_CAPACITY_MAX);

/**
 * Базовая форма Room_Type без id — общая часть create/update.
 * Cross-field правило `nameRu обязателен` (Req 3.4) применяется через
 * `.superRefine`: zod привяжет issue к точному пути `["names","ru"]`,
 * и `fieldErrorsFromZod` распознает его как `nameRu: namesInvalid`.
 */
const roomTypeBaseShape = z.object({
  code: roomTypeCodeSchema,
  names: localizedNameMap,
  description: localizedDescriptionMap.optional(),
  baseCapacity: roomTypeCapacitySchema,
  bedType: bedTypeSchema,
});

export const createRoomTypeSchema = roomTypeBaseShape.superRefine(
  (value, ctx) => {
    if (!value.names.ru) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["names", "ru"],
        message: "Russian name is required (Req 3.4 fallback locale).",
      });
    }
  },
);

export type CreateRoomTypeInput = z.infer<typeof createRoomTypeSchema>;

/**
 * Update — добавляем id (UUID). Бизнес-правила те же, что у create;
 * tenant-context приходит через RLS (`withTenant`) и не валидируется
 * на уровне формы.
 */
export const updateRoomTypeSchema = roomTypeBaseShape
  .extend({
    id: z.string().uuid(),
  })
  .superRefine((value, ctx) => {
    if (!value.names.ru) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["names", "ru"],
        message: "Russian name is required (Req 3.4 fallback locale).",
      });
    }
  });

export type UpdateRoomTypeInput = z.infer<typeof updateRoomTypeSchema>;

/**
 * Поля формы Room_Type. Перечисление закрытое — `fieldErrorsFromZod`
 * игнорирует issues по любым другим путям, чтобы UI не получал ключи,
 * для которых нет input'а.
 */
export type RoomTypeField =
  | "code"
  | "nameRu"
  | "nameKk"
  | "nameEn"
  | "descriptionRu"
  | "descriptionKk"
  | "descriptionEn"
  | "baseCapacity"
  | "bedType";

/** Закрытый набор i18n-ключей ошибок Room_Type (Req 3.9, 3.10, 12.13). */
export type RoomTypeErrorKey =
  | "errors.roomType.codeInvalid"
  | "errors.roomType.codeTaken"
  | "errors.roomType.namesInvalid"
  | "errors.roomType.descriptionInvalid"
  | "errors.roomType.capacityInvalid"
  | "errors.roomType.bedTypeInvalid"
  | "errors.roomType.referencedByRoom"
  | "errors.roomType.notFound"
  | "errors.roomType.unknown";

export type RoomTypeFieldErrors = Partial<
  Record<RoomTypeField, RoomTypeErrorKey>
>;

/** Резерв на ru для отсутствующих переводов (Req 12.13). */
export const ROOM_TYPE_FALLBACK_LOCALE: Locale = "ru";

const ROOM_TYPE_MESSAGES: Readonly<
  Record<RoomTypeErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.roomType.codeInvalid": {
    ru: `Код категории номера должен содержать от ${ROOM_TYPE_CODE_MIN} до ${ROOM_TYPE_CODE_MAX} символов: только заглавные латинские буквы A–Z, цифры 0–9 и символ подчёркивания.`,
    kk: `Бөлме санатының коды ${ROOM_TYPE_CODE_MIN}–${ROOM_TYPE_CODE_MAX} таңбадан тұруы керек: тек A–Z бас әріптері, 0–9 сандары және астын сызу таңбасы.`,
    en: `Room type code must contain ${ROOM_TYPE_CODE_MIN}–${ROOM_TYPE_CODE_MAX} characters: uppercase A–Z, digits 0–9, and underscore only.`,
  },
  "errors.roomType.codeTaken": {
    ru: "Эта категория с таким кодом уже существует. Выберите другой код.",
    kk: "Бұл код бар санатта қолданылған. Басқа кодты таңдаңыз.",
    en: "A room type with this code already exists. Choose a different code.",
  },
  "errors.roomType.namesInvalid": {
    ru: `Введите название категории на русском языке (до ${ROOM_TYPE_NAME_MAX} символов). Названия на других языках опциональны и не должны превышать ${ROOM_TYPE_NAME_MAX} символов.`,
    kk: `Санат атауын орыс тілінде енгізіңіз (${ROOM_TYPE_NAME_MAX} таңбаға дейін). Басқа тілдердегі атаулар міндетті емес және ${ROOM_TYPE_NAME_MAX} таңбадан аспауы керек.`,
    en: `Enter the room type name in Russian (up to ${ROOM_TYPE_NAME_MAX} characters). Names in other languages are optional and must not exceed ${ROOM_TYPE_NAME_MAX} characters.`,
  },
  "errors.roomType.descriptionInvalid": {
    ru: `Описание категории не должно превышать ${ROOM_TYPE_DESCRIPTION_MAX} символов на каждом языке.`,
    kk: `Санат сипаттамасы әр тілде ${ROOM_TYPE_DESCRIPTION_MAX} таңбадан аспауы керек.`,
    en: `Room type description must not exceed ${ROOM_TYPE_DESCRIPTION_MAX} characters per language.`,
  },
  "errors.roomType.capacityInvalid": {
    ru: `Базовая вместимость должна быть целым числом от ${ROOM_TYPE_CAPACITY_MIN} до ${ROOM_TYPE_CAPACITY_MAX}.`,
    kk: `Базалық сыйымдылық ${ROOM_TYPE_CAPACITY_MIN}–${ROOM_TYPE_CAPACITY_MAX} аралығындағы бүтін сан болуы керек.`,
    en: `Base capacity must be an integer between ${ROOM_TYPE_CAPACITY_MIN} and ${ROOM_TYPE_CAPACITY_MAX}.`,
  },
  "errors.roomType.bedTypeInvalid": {
    ru: "Выберите тип кровати из списка.",
    kk: "Тізімнен төсек түрін таңдаңыз.",
    en: "Choose a bed type from the list.",
  },
  "errors.roomType.referencedByRoom": {
    ru: "Невозможно удалить категорию: на неё ссылается хотя бы один номер. Удалите или переназначьте номера и попробуйте снова.",
    kk: "Санатты жою мүмкін емес: оған кемінде бір бөлме сілтеме жасайды. Бөлмелерді жойыңыз немесе басқа санатқа ауыстырып, қайталап көріңіз.",
    en: "Cannot delete the room type: at least one room references it. Delete or reassign the rooms and try again.",
  },
  "errors.roomType.notFound": {
    ru: "Категория не найдена или уже удалена.",
    kk: "Санат табылмады немесе жойылған.",
    en: "Room type not found or already deleted.",
  },
  "errors.roomType.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

/**
 * Локализует ключ ошибки Room_Type. Неизвестный ключ или язык падают в
 * резерв на ru (Req 12.13). Сам ключ как «raw» наружу не отдаём.
 */
export function localizeRoomTypeError(
  key: RoomTypeErrorKey,
  locale: Locale = ROOM_TYPE_FALLBACK_LOCALE,
): string {
  const entry = ROOM_TYPE_MESSAGES[key];
  if (!entry) {
    return ROOM_TYPE_MESSAGES["errors.roomType.unknown"][
      ROOM_TYPE_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[ROOM_TYPE_FALLBACK_LOCALE];
}

/**
 * Сопоставление путей zod-issue → пар (`field`, `key`).
 * Закрытый список:
 *   - `code`            → codeInvalid
 *   - `names.<locale>`  → name<Locale> + namesInvalid
 *   - `description.<L>` → description<Locale> + descriptionInvalid
 *   - `baseCapacity`    → capacityInvalid
 *   - `bedType`         → bedTypeInvalid
 *
 * Любой нераспознанный путь молча игнорируется, чтобы UI не показывал
 * ошибки по полям, которых на форме нет.
 */
function pathToFieldAndKey(
  path: ReadonlyArray<string | number>,
): { field: RoomTypeField; key: RoomTypeErrorKey } | null {
  const head = path[0];
  if (head === "code") {
    return { field: "code", key: "errors.roomType.codeInvalid" };
  }
  if (head === "baseCapacity") {
    return { field: "baseCapacity", key: "errors.roomType.capacityInvalid" };
  }
  if (head === "bedType") {
    return { field: "bedType", key: "errors.roomType.bedTypeInvalid" };
  }
  if (head === "names") {
    const sub = path[1];
    if (sub === "ru")
      return { field: "nameRu", key: "errors.roomType.namesInvalid" };
    if (sub === "kk")
      return { field: "nameKk", key: "errors.roomType.namesInvalid" };
    if (sub === "en")
      return { field: "nameEn", key: "errors.roomType.namesInvalid" };
    return null;
  }
  if (head === "description") {
    const sub = path[1];
    if (sub === "ru")
      return {
        field: "descriptionRu",
        key: "errors.roomType.descriptionInvalid",
      };
    if (sub === "kk")
      return {
        field: "descriptionKk",
        key: "errors.roomType.descriptionInvalid",
      };
    if (sub === "en")
      return {
        field: "descriptionEn",
        key: "errors.roomType.descriptionInvalid",
      };
    return null;
  }
  return null;
}

/**
 * Преобразует `ZodError` в `RoomTypeFieldErrors`. Повторные issue по
 * одному полю схлопываются в одну запись (первый wins) — UI не должен
 * показывать несколько красных плашек под одним input'ом.
 */
export function fieldErrorsFromZod(error: z.ZodError): RoomTypeFieldErrors {
  const errors: RoomTypeFieldErrors = {};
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
 * подходит под `createRoomTypeSchema`. Используется самим Server Action
 * перед `safeParse`. Тестируется отдельно (`parseRoomTypeFormData`).
 *
 * Принимаем как FormData (форма shadcn/ui), так и обычный объект
 * (для unit/integration тестов и программного вызова).
 */
export interface RawRoomTypeInput {
  readonly code?: unknown;
  readonly nameRu?: unknown;
  readonly nameKk?: unknown;
  readonly nameEn?: unknown;
  readonly descriptionRu?: unknown;
  readonly descriptionKk?: unknown;
  readonly descriptionEn?: unknown;
  readonly baseCapacity?: unknown;
  readonly bedType?: unknown;
  readonly id?: unknown;
}

/**
 * Группирует плоские поля формы (`nameRu`, `nameKk`, …) в вложенные
 * структуры (`names`, `description`), которые ожидает schema. Сюда же
 * сводим `baseCapacity` (string из FormData) к числу.
 *
 * `description` опускается, если все три перевода отсутствуют — это
 * соответствует `description.optional()` в schema. Если хотя бы один
 * перевод задан, ставим объект с тремя ключами (значения которых
 * пройдут через `localizedString` и нормализуются до `undefined` /
 * валидной строки).
 */
export function shapeRoomTypeInput(raw: RawRoomTypeInput): {
  code: unknown;
  names: { ru: unknown; kk: unknown; en: unknown };
  description?: { ru: unknown; kk: unknown; en: unknown };
  baseCapacity: unknown;
  bedType: unknown;
} {
  const names = {
    ru: raw.nameRu,
    kk: raw.nameKk,
    en: raw.nameEn,
  };

  const hasAnyDescription =
    raw.descriptionRu !== undefined ||
    raw.descriptionKk !== undefined ||
    raw.descriptionEn !== undefined;
  const description = hasAnyDescription
    ? {
        ru: raw.descriptionRu,
        kk: raw.descriptionKk,
        en: raw.descriptionEn,
      }
    : undefined;

  // baseCapacity — приходит как string из FormData; пустую строку
  // нормализуем к NaN, чтобы schema выдала capacityInvalid вместо
  // невнятной «Expected number, received string».
  let capacity: unknown = raw.baseCapacity;
  if (typeof capacity === "string") {
    const trimmed = capacity.trim();
    capacity = trimmed === "" ? Number.NaN : Number(trimmed);
  }

  return {
    code: typeof raw.code === "string" ? raw.code : raw.code,
    names,
    ...(description ? { description } : {}),
    baseCapacity: capacity,
    bedType: raw.bedType,
  };
}

/**
 * Извлекает значение поля из FormData и приводит к строке. Возвращает
 * `undefined`, если поле отсутствует (а не пустую строку), чтобы
 * `localizedString` мог различать «не задано» и «явно пустая строка».
 */
function fieldFromFormData(form: FormData, name: string): string | undefined {
  const raw = form.get(name);
  if (raw === null) {
    return undefined;
  }
  if (typeof raw === "string") {
    return raw;
  }
  // На форме могут быть File-инпуты; для Room_Type это нерелевантно,
  // но для безопасности явно отсекаем.
  return undefined;
}

/** Парсит FormData в `RawRoomTypeInput`. */
export function rawRoomTypeFromFormData(form: FormData): RawRoomTypeInput {
  return {
    id: fieldFromFormData(form, "id"),
    code: fieldFromFormData(form, "code"),
    nameRu: fieldFromFormData(form, "nameRu"),
    nameKk: fieldFromFormData(form, "nameKk"),
    nameEn: fieldFromFormData(form, "nameEn"),
    descriptionRu: fieldFromFormData(form, "descriptionRu"),
    descriptionKk: fieldFromFormData(form, "descriptionKk"),
    descriptionEn: fieldFromFormData(form, "descriptionEn"),
    baseCapacity: fieldFromFormData(form, "baseCapacity"),
    bedType: fieldFromFormData(form, "bedType"),
  };
}

/**
 * Список Locale-ключей в каноническом порядке (для прохода по
 * `RoomTypeTranslation` upserts в Server Action). Источник правды —
 * `localeSchema` из shared, чтобы добавление нового языка автоматом
 * раздвигало схему и translations-loop.
 */
export const SUPPORTED_LOCALES: ReadonlyArray<Locale> =
  localeSchema.options as ReadonlyArray<Locale>;
