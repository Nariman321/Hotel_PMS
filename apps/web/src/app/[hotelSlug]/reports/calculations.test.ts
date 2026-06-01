import { describe, expect, it } from "vitest";

import {
  adr,
  availableRoomNights,
  dailyRevenue,
  occupancyPercent,
  paymentTotals,
  revpar,
  soldRoomNights,
  type OccupancyReservation,
  type RevenuePayment,
} from "./calculations";

/**
 * Тесты расчётов отчётов (task 11.1–11.3, Req 15.6–15.9).
 */

describe("soldRoomNights", () => {
  const res: OccupancyReservation[] = [
    {
      checkInIso: "2026-01-01",
      checkOutIso: "2026-01-04",
      status: "CHECKED_OUT",
    }, // 3 ночи: 01,02,03
    {
      checkInIso: "2026-01-03",
      checkOutIso: "2026-01-05",
      status: "CHECKED_IN",
    }, // 2 ночи: 03,04
  ];

  it("считает номеро-ночи в периоде", () => {
    // период 01..04 включительно (Stay_Date 01,02,03,04)
    expect(soldRoomNights(res, "2026-01-01", "2026-01-04")).toBe(3 + 2);
  });

  it("обрезает по границам периода", () => {
    // период только 01..02 → первая бронь даёт 01,02 = 2; вторая 0
    expect(soldRoomNights(res, "2026-01-01", "2026-01-02")).toBe(2);
  });

  it("ноль, если нет пересечения", () => {
    expect(soldRoomNights(res, "2026-02-01", "2026-02-10")).toBe(0);
  });
});

describe("availableRoomNights (Req 15.6, 15.8)", () => {
  it("вычитает OOO Room по дням", () => {
    const ooo = new Map<string, number>([["2026-01-02", 2]]);
    // 10 Room × 3 дня = 30, минус 2 OOO во второй день = 28
    expect(
      availableRoomNights(10, ooo, ["2026-01-01", "2026-01-02", "2026-01-03"]),
    ).toBe(28);
  });

  it("не уходит ниже нуля", () => {
    const ooo = new Map<string, number>([["2026-01-01", 20]]);
    expect(availableRoomNights(10, ooo, ["2026-01-01"])).toBe(0);
  });
});

describe("occupancyPercent (Req 15.6)", () => {
  it("округляет до одного знака", () => {
    expect(occupancyPercent(1, 3)).toBe(33.3);
    expect(occupancyPercent(2, 3)).toBe(66.7);
  });
  it("ноль при нулевом знаменателе", () => {
    expect(occupancyPercent(5, 0)).toBe(0);
  });
  it("100% при полной загрузке", () => {
    expect(occupancyPercent(28, 28)).toBe(100);
  });
});

describe("adr (Req 15.7)", () => {
  it("делит выручку на проданные ночи", () => {
    expect(adr("30000", 3)?.toFixed(2)).toBe("10000.00");
  });
  it("null при нуле проданных ночей (UI: —)", () => {
    expect(adr("30000", 0)).toBeNull();
  });
  it("банковское округление", () => {
    // 10/4 = 2.5 → 2.50; 10/3 = 3.333... → 3.33
    expect(adr("10", 3)?.toFixed(2)).toBe("3.33");
  });
});

describe("revpar (Req 15.8)", () => {
  it("делит выручку на доступные ночи", () => {
    expect(revpar("28000", 28).toFixed(2)).toBe("1000.00");
  });
  it("0.00 при нулевом знаменателе", () => {
    expect(revpar("28000", 0).toFixed(2)).toBe("0.00");
  });
});

describe("dailyRevenue (Req 15.9)", () => {
  const payments: RevenuePayment[] = [
    { dayIso: "2026-01-01", method: "CASH", amount: "5000" },
    { dayIso: "2026-01-01", method: "KASPI", amount: "3000" },
    { dayIso: "2026-01-01", method: "CASH", amount: "-1000" }, // сторно
    { dayIso: "2026-01-02", method: "CARD", amount: "7000" },
  ];

  it("группирует по дням и методам с учётом сторно", () => {
    const rows = dailyRevenue(payments, ["2026-01-01", "2026-01-02"]);
    expect(rows[0].cash.toFixed(2)).toBe("4000.00"); // 5000-1000
    expect(rows[0].kaspi.toFixed(2)).toBe("3000.00");
    expect(rows[0].total.toFixed(2)).toBe("7000.00");
    expect(rows[1].card.toFixed(2)).toBe("7000.00");
    expect(rows[1].total.toFixed(2)).toBe("7000.00");
  });

  it("дни без платежей — нули", () => {
    const rows = dailyRevenue([], ["2026-01-01"]);
    expect(rows[0].total.toFixed(2)).toBe("0.00");
  });
});

describe("paymentTotals (Req 15.10)", () => {
  it("суммирует по методам со знаком", () => {
    const totals = paymentTotals([
      { dayIso: "x", method: "CASH", amount: "5000" },
      { dayIso: "x", method: "CASH", amount: "-1000" },
      { dayIso: "x", method: "CARD", amount: "2000" },
    ]);
    expect(totals.cash.toFixed(2)).toBe("4000.00");
    expect(totals.card.toFixed(2)).toBe("2000.00");
    expect(totals.total.toFixed(2)).toBe("6000.00");
  });
});
