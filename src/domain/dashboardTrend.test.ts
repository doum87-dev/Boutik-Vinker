import { describe, expect, it } from "vitest";
import { summarize } from "./dashboard";
import { previousRange } from "./dates";
import type { Sale } from "./types";

const sale = (id: string, createdAt: string, total: number): Sale =>
  ({ id, createdAt, total, profit: total / 4, cost: total * 0.75, sellerId: "s", sellerName: "Awa", paymentMethod: "especes", lines: [] }) as unknown as Sale;

const base = { products: [], lots: [], sellers: [], expiryAlertDays: 7 };

describe("previousRange", () => {
  it("compares today with yesterday up to the same hour", () => {
    const range = previousRange("today", new Date("2026-12-01T15:00:00Z"));
    expect(range).toEqual({ from: "2026-11-30T00:00:00.000Z", to: "2026-11-30T15:00:00.000Z" });
  });
  it("compares the week with last week up to the same moment", () => {
    // Wednesday 2026-12-02 12:00 → Monday 2026-11-30 is the start of the week.
    const range = previousRange("week", new Date("2026-12-02T12:00:00Z"));
    expect(range.from).toBe("2026-11-23T00:00:00.000Z");
    expect(range.to).toBe("2026-11-25T12:00:00.000Z");
  });
  it("crosses the year for the month", () => {
    const range = previousRange("month", new Date("2026-01-10T00:00:00Z"));
    expect(range.from).toBe("2025-12-01T00:00:00.000Z");
    expect(range.to).toBe("2025-12-10T00:00:00.000Z");
  });
});

describe("summarize trend", () => {
  const now = new Date("2026-12-01T15:00:00Z");
  const sales = [sale("a", "2026-12-01T09:10:00.000Z", 1000), sale("b", "2026-12-01T09:50:00.000Z", 2000), sale("c", "2026-11-30T10:00:00.000Z", 1500), sale("late", "2026-11-30T18:00:00.000Z", 9999)];

  it("counts only the same stretch of yesterday, and the average basket", () => {
    const summary = summarize({ ...base, sales, period: "today", now });
    expect(summary.previous).toMatchObject({ revenue: 1500, saleCount: 1 });
    expect(summary.revenue).toBe(3000);
    expect(summary.averageBasket).toBe(1500);
  });

  it("builds hourly buckets with the current hour marked", () => {
    const summary = summarize({ ...base, sales, period: "today", now });
    expect(summary.buckets.find((b) => b.key === "09")).toMatchObject({ total: 3000, count: 2 });
    expect(summary.buckets.filter((b) => b.current).map((b) => b.key)).toEqual(["15"]);
  });

  it("builds one bucket per day, seven for a week and up to today for a month", () => {
    expect(summarize({ ...base, sales, period: "week", now }).buckets).toHaveLength(7);
    const month = summarize({ ...base, sales, period: "month", now }).buckets;
    expect(month).toHaveLength(1);
    expect(month[0]).toMatchObject({ key: "2026-12-01", total: 3000, current: true });
  });

  it("ignores cancelled sales in the comparison", () => {
    const voided = { ...sale("v", "2026-11-30T09:00:00.000Z", 5000), voided: { id: "x" } } as unknown as Sale;
    expect(summarize({ ...base, sales: [voided], period: "today", now }).previous.revenue).toBe(0);
  });
});
