import { lineCostFromAverage, receiveStock } from "./costing";
import { lineRevenue } from "./money";
import { consumeLots, DEFAULT_LOW_STOCK, effectiveThreshold } from "./stock";
import { roundQty } from "./units";
import type {
  AppState,
  Customer,
  DayClosing,
  ProductInput,
  Repayment,
  Sale,
  SaleInput,
  StockAdjustmentInput,
  StockCostInput,
  SaleLine,
  Seller,
  Settings,
  StockEntry,
  StockEntryInput,
  Supplier,
  SyncOperation,
} from "./types";

const CATALOG = new Set<SyncOperation["type"]>([
  "settings.upsert",
  "seller.upsert",
  "product.upsert",
  "customer.upsert",
  "supplier.upsert",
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
    suppliers: {},
    stockEntries: {},
    adjustments: {},
    closings: {},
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
  const costs = costCorrections(sorted);
  for (const op of sorted) {
    if (CATALOG.has(op.type)) applyCatalog(state, op);
  }
  // Settings may arrive after the products: thresholds are resolved once everything is known.
  for (const product of Object.values(state.products)) {
    product.lowStockThreshold = effectiveThreshold(product.thresholdOverride, product.category, state.settings?.categoryThresholds);
  }
  for (const op of sorted) {
    if (!CATALOG.has(op.type)) applyMovement(state, op, costs);
  }
  return state;
}

/**
 * Prices filled in after the fact, by entry id (the latest correction wins).
 * They are applied where the entry sits in time, so the average cost, and the
 * profit of the sales that followed, are recomputed as if the price had been known.
 */
function costCorrections(sorted: SyncOperation[]): Map<string, number> {
  const costs = new Map<string, number>();
  for (const op of sorted) {
    if (op.type !== "stock.cost" || !op.payload || typeof op.payload !== "object") continue;
    const input = op.payload as StockCostInput;
    if (input.entryId && Number.isInteger(input.purchaseCost) && input.purchaseCost >= 0) costs.set(input.entryId, input.purchaseCost);
  }
  return costs;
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
        lowStockThreshold: input.lowStockThreshold ?? DEFAULT_LOW_STOCK,
        thresholdOverride: input.lowStockThreshold ?? null,
        units: input.units.map((unit) => ({ ...unit })),
        stockBase: previous?.stockBase ?? 0,
        avgCost: previous?.avgCost ?? 0,
      };
      return;
    }
    case "supplier.upsert": {
      const supplier = op.payload as Supplier;
      if (!supplier.id || !supplier.name) return;
      state.suppliers[supplier.id] = { ...supplier };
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

function applyMovement(state: AppState, op: SyncOperation, costs: Map<string, number>): void {
  if (!op.payload || typeof op.payload !== "object") return;
  switch (op.type) {
    case "stock.entry":
      applyStockEntry(state, op.payload as StockEntryInput, costs);
      return;
    case "stock.adjustment":
      applyAdjustment(state, op.payload as StockAdjustmentInput);
      return;
    case "day.close": {
      const closing = op.payload as DayClosing;
      if (!closing.id || !/^\d{4}-\d{2}-\d{2}$/.test(closing.date ?? "") || state.closings[closing.id]) return;
      state.closings[closing.id] = { ...closing, checkedSaleIds: closing.checkedSaleIds ?? [], expected: closing.expected ?? {}, counted: closing.counted ?? {} };
      return;
    }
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

function applyStockEntry(state: AppState, rawInput: StockEntryInput, costs: Map<string, number>): void {
  if (!rawInput.id || state.stockEntries[rawInput.id]) return;
  const missing = rawInput.purchaseCost === null || rawInput.purchaseCost === undefined;
  const corrected = missing ? costs.get(rawInput.id) : undefined;
  const input: StockEntryInput = corrected === undefined ? rawInput : { ...rawInput, purchaseCost: corrected };
  const baseQuantity = roundQty(input.quantity * input.factor);
  const costMissing = input.purchaseCost === null || input.purchaseCost === undefined;
  const totalCost = costMissing ? 0 : input.quantity * (input.purchaseCost as number);
  if (!(baseQuantity > 0) || (!costMissing && !((input.purchaseCost as number) >= 0))) return;
  const entry: StockEntry = { ...input, purchaseCost: costMissing ? null : input.purchaseCost, baseQuantity, totalCost, costMissing };
  state.stockEntries[entry.id] = entry;
  const product = state.products[entry.productId];
  if (!product) return;
  if (costMissing) {
    // Unknown price: the stock grows, the average cost stays as it was.
    product.stockBase = roundQty(product.stockBase + baseQuantity);
  } else {
    const next = receiveStock(product.stockBase, product.avgCost, baseQuantity, totalCost);
    product.stockBase = next.stockBase;
    product.avgCost = next.avgCost;
  }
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

function applyAdjustment(state: AppState, input: StockAdjustmentInput): void {
  if (!input.id || state.adjustments[input.id]) return;
  const product = state.products[input.productId];
  const delta = roundQty(Number(input.baseDelta));
  if (!product || !Number.isFinite(delta) || delta === 0) return;
  product.stockBase = roundQty(product.stockBase + delta);
  if (delta < 0) {
    consumeLots(Object.values(state.lots), product.id, -delta);
  } else {
    state.lots[input.id] = {
      id: input.id,
      productId: product.id,
      productName: product.name,
      supplierName: "Ajustement",
      expiryDate: null,
      remainingBase: delta,
      receivedBase: delta,
    };
  }
  state.adjustments[input.id] = { ...input, baseDelta: delta, cost: lineCostFromAverage(Math.abs(delta), product.avgCost) };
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
