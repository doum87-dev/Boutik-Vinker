import { abidjanDateISO, daysUntil, inPeriod, periodRange, type Period } from "./dates";
import { isLowStock } from "./stock";
import type { Lot, PaymentMethod, Product, Sale, Seller } from "./types";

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

export interface DashboardSummary {
  revenue: number;
  profit: number;
  cost: number;
  saleCount: number;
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
  period: Period;
  now?: Date;
  expiryAlertDays: number;
  sellerId?: string | null;
}): DashboardSummary {
  const now = input.now ?? new Date();
  const range = periodRange(input.period, now);
  const today = abidjanDateISO(now);
  const sales = input.sales.filter(
    (sale) => inPeriod(sale.createdAt, range) && (!input.sellerId || sale.sellerId === input.sellerId),
  );

  const payments = new Map<PaymentMethod, PaymentTotal>();
  const bySeller = new Map<string, SellerTotal>();
  const byProduct = new Map<string, RankedProduct>();
  let revenue = 0;
  let profit = 0;
  let cost = 0;

  for (const sale of sales) {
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

  const expiring = input.lots
    .filter((lot) => lot.expiryDate && lot.remainingBase > 0)
    .map((lot) => ({ lot, days: daysUntil(lot.expiryDate!, today) }))
    .filter((item) => item.days <= input.expiryAlertDays)
    .sort((a, b) => a.days - b.days);

  return {
    revenue,
    profit,
    cost,
    saleCount: sales.length,
    payments: [...payments.values()].sort((a, b) => b.total - a.total),
    sellers: [...bySeller.values()].sort((a, b) => b.total - a.total),
    bestSellers: [...byProduct.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    lowStock: input.products
      .filter(isLowStock)
      .sort((a, b) => a.stockBase / Math.max(a.lowStockThreshold, 1) - b.stockBase / Math.max(b.lowStockThreshold, 1)),
    expiring,
  };
}
