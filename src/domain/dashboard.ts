import { abidjanDateISO, daysUntil, inPeriod, periodRange, previousRange, type Period } from "./dates";
import { summarizeExpenses, type ExpenseSummary } from "./ledger";
import { isLowStock } from "./stock";
import type { LedgerEntry, Lot, PaymentMethod, Product, Sale, Seller } from "./types";

export interface PaymentTotal {
  method: PaymentMethod;
  total: number;
  count: number;
}

export interface SellerTotal {
  sellerId: string;
  sellerName: string;
  total: number;
  profit: number;
  count: number;
}

export interface RankedProduct {
  productId: string;
  name: string;
  revenue: number;
  baseQuantity: number;
  profit: number;
}

export interface ExpiryAlert {
  lot: Lot;
  days: number;
}

/** Sales over time: one bar per hour (today) or per day (week, month). */
export interface TimeBucket {
  key: string;
  label: string;
  total: number;
  count: number;
  /** The hour or day we are in right now. */
  current: boolean;
}

export interface DashboardSummary {
  revenue: number;
  profit: number;
  /** Revenue, profit and ticket count of the same stretch of the previous period. */
  previous: { revenue: number; profit: number; saleCount: number; expenses: number };
  /** Charges of the period (rent, wages…). Always 0 for a seller's own view. */
  expenses: ExpenseSummary;
  /** Profit on the goods sold, minus the charges. */
  netProfit: number;
  previousNetProfit: number;
  averageBasket: number;
  buckets: TimeBucket[];
  cost: number;
  saleCount: number;
  /** Cancelled sales of the period (kept out of every other figure). */
  voidedCount: number;
  voidedTotal: number;
  /** Discounts granted on the sales that count. */
  discountTotal: number;
  payments: PaymentTotal[];
  sellers: SellerTotal[];
  bestSellers: RankedProduct[];
  lowStock: Product[];
  expiring: ExpiryAlert[];
}

export function summarize(input: {
  sales: Sale[];
  products: Product[];
  lots: Lot[];
  sellers: Seller[];
  /** Ledger lines, for the owner's overall view only. */
  ledger?: LedgerEntry[];
  period: Period;
  now?: Date;
  expiryAlertDays: number;
  sellerId?: string | null;
}): DashboardSummary {
  const now = input.now ?? new Date();
  const range = periodRange(input.period, now);
  const today = abidjanDateISO(now);
  const inScope = input.sales.filter(
    (sale) => inPeriod(sale.createdAt, range) && (!input.sellerId || sale.sellerId === input.sellerId),
  );
  // A cancelled sale counts for nothing, but its number and amount stay visible.
  const sales = inScope.filter((sale) => !sale.voided);
  const voided = inScope.filter((sale) => sale.voided);

  const payments = new Map<PaymentMethod, PaymentTotal>();
  const bySeller = new Map<string, SellerTotal>();
  const byProduct = new Map<string, RankedProduct>();
  let revenue = 0;
  let profit = 0;
  let cost = 0;
  let discountTotal = 0;

  for (const sale of sales) {
    discountTotal += sale.discount ?? 0;
    revenue += sale.total;
    profit += sale.profit;
    cost += sale.cost;
    const payment = payments.get(sale.paymentMethod) ?? { method: sale.paymentMethod, total: 0, count: 0 };
    payment.total += sale.total;
    payment.count += 1;
    payments.set(sale.paymentMethod, payment);

    const currentName = input.sellers.find((seller) => seller.id === sale.sellerId)?.name ?? sale.sellerName;
    const seller = bySeller.get(sale.sellerId) ?? {
      sellerId: sale.sellerId,
      sellerName: currentName,
      total: 0,
      profit: 0,
      count: 0,
    };
    seller.total += sale.total;
    seller.profit += sale.profit;
    seller.count += 1;
    seller.sellerName = currentName;
    bySeller.set(sale.sellerId, seller);

    for (const line of sale.lines) {
      const productName = input.products.find((product) => product.id === line.productId)?.name ?? line.productName;
      const ranked = byProduct.get(line.productId) ?? {
        productId: line.productId,
        name: productName,
        revenue: 0,
        baseQuantity: 0,
        profit: 0,
      };
      ranked.revenue += line.lineTotal;
      ranked.baseQuantity += line.baseQuantity;
      ranked.profit += line.lineTotal - line.lineCost;
      ranked.name = productName;
      byProduct.set(line.productId, ranked);
    }
  }

  const prevRange = previousRange(input.period, now);
  const prev = { revenue: 0, profit: 0, saleCount: 0, expenses: 0 };
  for (const sale of input.sales) {
    if (sale.voided || !inPeriod(sale.createdAt, prevRange) || (input.sellerId && sale.sellerId !== input.sellerId)) continue;
    prev.revenue += sale.total;
    prev.profit += sale.profit;
    prev.saleCount += 1;
  }

  // Charges belong to the shop, not to a seller: a filtered view shows none.
  const ledger = input.sellerId ? [] : input.ledger ?? [];
  const expenses = summarizeExpenses(ledger, range);
  prev.expenses = summarizeExpenses(ledger, prevRange).total;

  const expiring = input.lots
    .filter((lot) => lot.expiryDate && lot.remainingBase > 0)
    .map((lot) => ({ lot, days: daysUntil(lot.expiryDate!, today) }))
    .filter((item) => item.days <= input.expiryAlertDays)
    .sort((a, b) => a.days - b.days);

  return {
    revenue,
    profit,
    previous: prev,
    expenses,
    netProfit: profit - expenses.total,
    previousNetProfit: prev.profit - prev.expenses,
    averageBasket: sales.length ? Math.round(revenue / sales.length) : 0,
    buckets: buildBuckets(sales, input.period, now),
    cost,
    saleCount: sales.length,
    voidedCount: voided.length,
    voidedTotal: voided.reduce((sum, sale) => sum + sale.total, 0),
    discountTotal,
    payments: [...payments.values()].sort((a, b) => b.total - a.total),
    sellers: [...bySeller.values()].sort((a, b) => b.total - a.total),
    bestSellers: [...byProduct.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    lowStock: input.products
      .filter(isLowStock)
      .sort((a, b) => a.stockBase / Math.max(a.lowStockThreshold, 1) - b.stockBase / Math.max(b.lowStockThreshold, 1)),
    expiring,
  };
}

/** Abidjan is UTC+0, so the hour and the day are read straight from the timestamp. */
function buildBuckets(sales: Sale[], period: Period, now: Date): TimeBucket[] {
  const totals = new Map<string, { total: number; count: number }>();
  const keyOf = (createdAt: string) => (period === "today" ? createdAt.slice(11, 13) : createdAt.slice(0, 10));
  for (const sale of sales) {
    const entry = totals.get(keyOf(sale.createdAt)) ?? { total: 0, count: 0 };
    entry.total += sale.total;
    entry.count += 1;
    totals.set(keyOf(sale.createdAt), entry);
  }
  const range = periodRange(period, now);
  const stamp = now.toISOString();
  const make = (key: string, label: string, current: boolean): TimeBucket => ({ key, label, current, ...(totals.get(key) ?? { total: 0, count: 0 }) });
  if (period === "today") {
    const hours = [...totals.keys()].map(Number);
    const nowHour = Number(stamp.slice(11, 13));
    const first = Math.min(6, nowHour, ...hours);
    const last = Math.max(20, nowHour, ...hours);
    const result: TimeBucket[] = [];
    for (let hour = first; hour <= last; hour += 1) {
      const key = String(hour).padStart(2, "0");
      result.push(make(key, `${hour} h`, hour === nowHour));
    }
    return result;
  }
  const result: TimeBucket[] = [];
  const todayIso = stamp.slice(0, 10);
  // A week shows its seven days; a month stops at today.
  const lastDay = period === "week" ? new Date(Date.parse(range.to) - 86_400_000).toISOString().slice(0, 10) : todayIso;
  const weekdays = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];
  let day = range.from.slice(0, 10);
  for (let index = 0; day <= lastDay; index += 1) {
    const label = period === "week" ? weekdays[index] : String(Number(day.slice(8, 10)));
    result.push(make(day, label, day === todayIso));
    day = new Date(Date.parse(`${day}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
  }
  return result;
}
