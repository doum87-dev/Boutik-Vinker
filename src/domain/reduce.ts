import { lineCostFromAverage, receiveStock } from "./costing";
import { lineRevenue } from "./money";
import { consumeLots } from "./stock";
import { roundQty } from "./units";
import type {
  AppState,
  Customer,
  ProductInput,
  Repayment,
  Sale,
  SaleInput,
  SaleLine,
  Seller,
  Settings,
  StockEntry,
  StockEntryInput,
  SyncOperation,
} from "./types";

const CATALOG = new Set<SyncOperation["type"]>([
  "settings.upsert",
  "seller.upsert",
  "product.upsert",
  "customer.upsert",
]);

export function compareOps(a: { createdAt: string; id: string }, b: { createdAt: string; id: string }): number {
  if (a.createdAt < b.createdAt) return -1;
  if (a.createdAt > b.createdAt) return 1;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

export function emptyState(): AppState {
  return {
    settings: null,
    sellers: {},
    products: {},
    customers: {},
    stockEntries: {},
    sales: {},
    repayments: {},
    lots: {},
  };
}

/**
 * Rebuilds projections from the operation log.
 * Catalog edits are applied first (last write in time order wins) so a sale
 * can still find its product if the clocks are close. Stock and CUMP are then
 * replayed in (createdAt, id) order. Replaying the same log always yields the
 * same stock, cost and profit.
 */
export function reduceAll(ops: SyncOperation[]): AppState {
  const sorted = [...ops].sort(compareOps);
  const state = emptyState();
  for (const op of sorted) {
    if (CATALOG.has(op.type)) applyCatalog(state, op);
  }
  for (const op of sorted) {
    if (!CATALOG.has(op.type)) applyMovement(state, op);
  }
  return state;
}

function applyCatalog(state: AppState, op: SyncOperation): void {
  if (!op.payload || typeof op.payload !== "object") return;
  switch (op.type) {
    case "settings.upsert": {
      const settings = op.payload as Settings;
      if (settings.id !== "main" || !settings.storeName) return;
      state.settings = { ...settings, creditEnabled: Boolean(settings.creditEnabled) };
      return;
    }
    case "seller.upsert": {
      const seller = op.payload as Seller;
      if (!seller.id || !seller.name) return;
      state.sellers[seller.id] = { ...seller };
      return;
    }
    case "product.upsert": {
      const input = op.payload as ProductInput;
      if (!input.id || !input.name || !input.units?.length) return;
      const previous = state.products[input.id];
      state.products[input.id] = {
        ...input,
        units: input.units.map((unit) => ({ ...unit })),
        stockBase: previous?.stockBase ?? 0,
        avgCost: previous?.avgCost ?? 0,
      };
      return;
    }
    case "customer.upsert": {
      const customer = op.payload as Customer;
      if (!customer.id || !customer.name) return;
      state.customers[customer.id] = { ...customer };
      return;
    }
    default:
      return;
  }
}

function applyMovement(state: AppState, op: SyncOperation): void {
  if (!op.payload || typeof op.payload !== "object") return;
  switch (op.type) {
    case "stock.entry":
      applyStockEntry(state, op.payload as StockEntryInput);
      return;
    case "sale.create":
      applySale(state, op.payload as SaleInput);
      return;
    case "repayment.create": {
      const repayment = op.payload as Repayment;
      if (!repayment.id || state.repayments[repayment.id]) return;
      state.repayments[repayment.id] = { ...repayment };
      return;
    }
    default:
      return;
  }
}

function applyStockEntry(state: AppState, input: StockEntryInput): void {
  if (!input.id || state.stockEntries[input.id]) return;
  const baseQuantity = roundQty(input.quantity * input.factor);
  const totalCost = input.quantity * input.purchaseCost;
  if (!(baseQuantity > 0) || !(input.purchaseCost >= 0)) return;
  const entry: StockEntry = { ...input, baseQuantity, totalCost };
  state.stockEntries[entry.id] = entry;
  const product = state.products[entry.productId];
  if (!product) return;
  const next = receiveStock(product.stockBase, product.avgCost, baseQuantity, totalCost);
  product.stockBase = next.stockBase;
  product.avgCost = next.avgCost;
  state.lots[entry.id] = {
    id: entry.id,
    productId: entry.productId,
    productName: entry.productName || product.name,
    supplierName: entry.supplierName,
    expiryDate: entry.expiryDate,
    remainingBase: baseQuantity,
    receivedBase: baseQuantity,
  };
}

function applySale(state: AppState, input: SaleInput): void {
  if (!input.id || state.sales[input.id] || !input.lines?.length) return;
  const lines: SaleLine[] = [];
  for (const line of input.lines) {
    const baseQuantity = roundQty(line.quantity * line.factor);
    if (!(baseQuantity > 0)) continue;
    const product = state.products[line.productId];
    const avg = product?.avgCost ?? 0;
    const lineTotal = lineRevenue(line.quantity, line.unitPrice);
    const lineCost = product ? lineCostFromAverage(baseQuantity, avg) : 0;
    if (product) {
      product.stockBase = roundQty(product.stockBase - baseQuantity);
      consumeLots(Object.values(state.lots), product.id, baseQuantity);
    }
    lines.push({ ...line, baseQuantity, lineTotal, lineCost });
  }
  if (!lines.length) return;
  const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const cost = lines.reduce((sum, line) => sum + line.lineCost, 0);
  const sale: Sale = {
    ...input,
    lines,
    total,
    cost,
    profit: total - cost,
  };
  state.sales[sale.id] = sale;
}

export function customerBalance(state: AppState, customerId: string): number {
  let balance = 0;
  for (const sale of Object.values(state.sales)) {
    if (sale.paymentMethod === "credit" && sale.customerId === customerId) balance += sale.total;
  }
  for (const repayment of Object.values(state.repayments)) {
    if (repayment.customerId === customerId) balance -= repayment.amount;
  }
  return balance;
}
