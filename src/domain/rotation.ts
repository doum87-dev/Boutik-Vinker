import type { Sale } from "./types";

const DAY = 86_400_000;

function inWindow(sale: Sale, now: Date, days: number): boolean {
  const at = Date.parse(sale.createdAt);
  return Number.isFinite(at) && at <= now.getTime() && at > now.getTime() - days * DAY;
}

/** Base units sold over the last `days` days. */
export function soldBase(sales: Sale[], productId: string, now = new Date(), days = 30): number {
  let total = 0;
  for (const sale of sales) {
    if (sale.voided) continue;
    if (!inWindow(sale, now, days)) continue;
    for (const line of sale.lines) if (line.productId === productId) total += line.baseQuantity;
  }
  return total;
}

/**
 * Suggested alert threshold: what the product sells in `coverDays` days, at the average
 * pace of the last `windowDays` days, rounded up. `null` when it did not sell at all.
 */
export function suggestThreshold(sales: Sale[], productId: string, now = new Date(), windowDays = 30, coverDays = 7): number | null {
  const sold = soldBase(sales, productId, now, windowDays);
  if (!(sold > 0)) return null;
  return Math.max(1, Math.ceil((sold / windowDays) * coverDays));
}

/** How many sale lines each product had over the last `days` days: the favourites come first. */
export function popularity(sales: Sale[], now = new Date(), days = 30): Map<string, number> {
  const counts = new Map<string, number>();
  for (const sale of sales) {
    if (sale.voided) continue;
    if (!inWindow(sale, now, days)) continue;
    for (const line of sale.lines) counts.set(line.productId, (counts.get(line.productId) ?? 0) + 1);
  }
  return counts;
}
