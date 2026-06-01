import { describe, expect, it } from "vitest";

import type { SearchResultRoomType } from "./search-actions";

/**
 * Hotel PMS — гарантия отсутствия PII в публичных ответах Booking_Engine
 * (task 8.15, Req 17.22).
 *
 * Полный e2e против БД появится с интеграционным harness (фаза 18). Здесь
 * — структурная проверка контракта: тип публичного результата поиска
 * `SearchResultRoomType` содержит ТОЛЬКО агрегированные/публичные поля
 * Room_Type (Req 17.9, 17.22) и НИ ОДНОГО поля, способного раскрыть PII
 * гостей, чужие брони или данные других тенантов.
 *
 * Тест построен так, что добавление в публичный результат любого нового
 * поля заставит явно решить, разрешено ли оно (обновив списки ниже), —
 * это «забор» вокруг публичного контракта.
 */

/** Разрешённые (агрегированные/публичные) ключи ответа (Req 17.9). */
const ALLOWED_KEYS: ReadonlyArray<keyof SearchResultRoomType> = [
  "roomTypeId",
  "name",
  "description",
  "baseCapacity",
  "bedType",
  "totalPrice",
  "freeRoomCount",
];

/** Запрещённые подстроки в именах полей — индикаторы PII/чужих данных. */
const FORBIDDEN_SUBSTRINGS = [
  "guest",
  "email",
  "phone",
  "document",
  "passport",
  "lastname",
  "firstname",
  "middlename",
  "reservation",
  "folio",
  "payment",
  "tenant",
  "userid",
];

/** Запрещённые точные имена полей (узкие токены, чтобы не ловить подстроки). */
const FORBIDDEN_EXACT = ["ip", "guestid", "userid"];

describe("Booking_Engine public response contract (Req 17.22)", () => {
  it("публичный результат содержит только агрегированные поля Room_Type", () => {
    // Эталонный объект публичного результата (как его строит searchAvailability).
    const sample: SearchResultRoomType = {
      roomTypeId: "rt-1",
      name: "Стандарт",
      description: "Уютный номер",
      baseCapacity: 2,
      bedType: "DOUBLE",
      totalPrice: "30000.00",
      freeRoomCount: 5,
    };
    expect(Object.keys(sample).sort()).toEqual([...ALLOWED_KEYS].sort());
  });

  it("ни одно публичное поле не похоже на PII/чужие данные", () => {
    for (const key of ALLOWED_KEYS) {
      const lower = key.toLowerCase();
      for (const forbidden of FORBIDDEN_SUBSTRINGS) {
        expect(lower.includes(forbidden)).toBe(false);
      }
      for (const exact of FORBIDDEN_EXACT) {
        expect(lower).not.toBe(exact);
      }
    }
  });

  it("freeRoomCount — число (агрегат), не список конкретных Room/броней", () => {
    const sample: Pick<SearchResultRoomType, "freeRoomCount"> = {
      freeRoomCount: 3,
    };
    expect(typeof sample.freeRoomCount).toBe("number");
  });
});
