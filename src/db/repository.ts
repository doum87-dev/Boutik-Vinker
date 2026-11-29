import { customerBalance, reduceAll } from "../domain/reduce";
import { createId } from "../domain/id";
import { aggregateBase, assertEnoughStock, StockError } from "../domain/stock";
import { toBaseQuantity } from "../domain/units";
import type {
  AppState,
  Customer,
  DayClosing,
  ProductInput,
  Repayment,
  SaleInput,
  Seller,
  Settings,
  StockAdjustmentInput,
  StockCostInput,
  StockEntryInput,
  Supplier,
  SyncOperation,
} from "../domain/types";
import { canonicalSupplierName, supplierId, supplierNames } from "../domain/suppliers";
import { hashPin, isHashedPin } from "../domain/pin";
import { abidjanDateISO } from "../domain/dates";
import { countDifferences } from "../domain/inventory";
import { validateAdjustment, validatePin, validateProduct, validateSale, validateStockEntry } from "../domain/validate";
import { getDeviceId } from "../sync/config";
import { db } from "./db";

export { StockError };

export async function commitOperation(op: SyncOperation): Promise<void> {
  await db.transaction("rw", writeTables(), async () => {
    const existing = await db.operations.get(op.id);
    if (existing) return;
    if (op.type === "sale.create") await assertSaleInTransaction(op.payload as SaleInput);
    if (op.type === "repayment.create") await assertRepaymentInTransaction(op.payload as Repayment);
    if (op.type === "stock.adjustment") await assertAdjustmentInTransaction(op.payload as StockAdjustmentInput);
    await db.operations.add({ ...op, synced: false, seq: null });
    await writeProjections(reduceAll(await db.operations.toArray()));
  });
}

function writeTables() {
  return [db.operations, db.products, db.sales, db.stockEntries, db.customers, db.suppliers, db.stockAdjustments, db.dayClosings, db.repayments, db.sellers, db.settings, db.lots, db.meta];
}

const BATCH_TYPES = new Set<SyncOperation["type"]>(["product.upsert", "stock.entry", "stock.cost", "stock.adjustment", "day.close", "supplier.upsert", "customer.upsert", "seller.upsert", "settings.upsert"]);

/**
 * Commits several operations with a single replay of the log.
 * Meant for catalogue and stock operations (imports, delivery notes). Sales and
 * repayments are checked against the stored state, so they go through commitOperation.
 * Operations already stored (same id) are skipped, which makes a repeated import harmless.
 */
export async function commitOperations(ops: SyncOperation[]): Promise<{ added: number }> {
  if (ops.some((item) => !BATCH_TYPES.has(item.type))) throw new Error("Ce type d'opération ne peut pas être enregistré en lot.");
  if (!ops.length) return { added: 0 };
  return db.transaction("rw", writeTables(), async () => {
    const known = new Set((await db.operations.bulkGet(ops.map((item) => item.id))).filter(Boolean).map((item) => item!.id));
    const fresh = ops.filter((item, index) => !known.has(item.id) && ops.findIndex((other) => other.id === item.id) === index);
    if (!fresh.length) return { added: 0 };
    await db.operations.bulkAdd(fresh.map((item) => ({ ...item, synced: false, seq: null })));
    await writeProjections(reduceAll(await db.operations.toArray()));
    return { added: fresh.length };
  });
}

async function assertSaleInTransaction(input: SaleInput): Promise<void> {
  const settings = await db.settings.get("main");
  const message = validateSale(input, Boolean(settings?.creditEnabled));
  if (message) throw new Error(message);
  const products = await db.products.toArray();
  const byId = new Map(products.map((product) => [product.id, product]));
  const lines = input.lines.map((line) => ({
    productId: line.productId,
    baseQuantity: toBaseQuantity(line.quantity, line.factor),
  }));
  const requests = [...aggregateBase(lines).entries()].map(([productId, baseQuantity]) => {
    const product = byId.get(productId);
    if (!product || product.archived) throw new Error("Produit introuvable.");
    return { product, baseQuantity };
  });
  assertEnoughStock(requests);
}

async function assertAdjustmentInTransaction(input: StockAdjustmentInput): Promise<void> {
  const message = validateAdjustment(input);
  if (message) throw new Error(message);
  const product = await db.products.get(input.productId);
  if (!product || product.archived) throw new Error("Produit introuvable.");
  if (input.baseDelta < 0 && input.reason !== "comptage") assertEnoughStock([{ product, baseQuantity: -input.baseDelta }]);
}

async function assertRepaymentInTransaction(input: Repayment): Promise<void> {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("Montant invalide.");
  const state = reduceAll(await db.operations.toArray());
  const balance = customerBalance(state, input.customerId);
  if (input.amount > balance) throw new Error("Le remboursement dépasse le crédit en cours.");
}

export async function writeProjections(state: AppState): Promise<void> {
  await db.products.clear();
  await db.sales.clear();
  await db.stockEntries.clear();
  await db.customers.clear();
  await db.suppliers.clear();
  await db.stockAdjustments.clear();
  await db.dayClosings.clear();
  await db.repayments.clear();
  await db.sellers.clear();
  await db.settings.clear();
  await db.lots.clear();
  const products = Object.values(state.products);
  const sales = Object.values(state.sales);
  const entries = Object.values(state.stockEntries);
  const customers = Object.values(state.customers);
  const suppliers = Object.values(state.suppliers);
  const adjustments = Object.values(state.adjustments);
  const closings = Object.values(state.closings);
  const repayments = Object.values(state.repayments);
  const sellers = Object.values(state.sellers);
  const lots = Object.values(state.lots);
  if (products.length) await db.products.bulkAdd(products);
  if (sales.length) await db.sales.bulkAdd(sales);
  if (entries.length) await db.stockEntries.bulkAdd(entries);
  if (customers.length) await db.customers.bulkAdd(customers);
  if (suppliers.length) await db.suppliers.bulkAdd(suppliers);
  if (adjustments.length) await db.stockAdjustments.bulkAdd(adjustments);
  if (closings.length) await db.dayClosings.bulkAdd(closings);
  if (repayments.length) await db.repayments.bulkAdd(repayments);
  if (sellers.length) await db.sellers.bulkAdd(sellers);
  if (lots.length) await db.lots.bulkAdd(lots);
  if (state.settings) await db.settings.put(state.settings);
}

export async function rebuildProjections(): Promise<void> {
  await db.transaction("rw", writeTables(), async () => {
    const ops = await db.operations.toArray();
    await writeProjections(reduceAll(ops));
  });
}

export async function importOperations(ops: SyncOperation[]): Promise<void> {
  await db.transaction("rw", writeTables(), async () => {
    for (const op of ops) {
      const existing = await db.operations.get(op.id);
      if (!existing) await db.operations.add({ ...op, synced: false, seq: null });
    }
    await writeProjections(reduceAll(await db.operations.toArray()));
  });
}

export function op(type: SyncOperation["type"], payload: unknown, createdAt: string, id: string = createId()): SyncOperation {
  return { id, type, payload, createdAt, deviceId: getDeviceId() };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await commitOperation(op("settings.upsert", settings, settings.updatedAt));
}

export async function saveSeller(seller: Seller): Promise<void> {
  let pin = seller.pin;
  if (!isHashedPin(pin)) {
    const pinError = validatePin(pin);
    if (pinError) throw new Error(pinError);
    pin = await hashPin(pin);
  }
  if (!seller.name.trim()) throw new Error("Indiquez le nom.");
  await commitOperation(op("seller.upsert", { ...seller, pin }, seller.updatedAt));
}

export async function saveProduct(input: ProductInput): Promise<void> {
  const message = validateProduct(input);
  if (message) throw new Error(message);
  if (input.barcode.trim()) {
    const clash = await db.products.filter((product) => product.barcode === input.barcode.trim() && product.id !== input.id && !product.archived).first();
    if (clash) throw new Error(`Ce code-barres est déjà utilisé par ${clash.name}.`);
  }
  await commitOperation(op("product.upsert", { ...input, barcode: input.barcode.trim() }, input.updatedAt));
}

/** A stock removal with its reason, or a correction. Owner only (the server refuses it from a till). */
export async function saveAdjustment(input: StockAdjustmentInput): Promise<void> {
  await commitOperation(op("stock.adjustment", input, input.createdAt));
}

/**
 * Validates a physical count: for each counted product the gap with the stock on record
 * becomes a traced adjustment (reason "comptage") carrying what was expected and counted.
 * Products with no gap are left alone. Everything is written in one go.
 */
export async function saveCount(
  counted: Record<string, number | null | undefined>,
  seller: { id: string; name: string },
  note = "",
): Promise<{ counted: number; adjusted: number }> {
  const products = await db.products.toArray();
  const lines = countDifferences(products, counted);
  const now = Date.now();
  const countId = createId();
  const businessDate = abidjanDateISO(new Date(now));
  const ops: SyncOperation[] = [];
  lines
    .filter((line) => line.delta !== 0)
    .forEach((line, index) => {
      const at = new Date(now + index).toISOString();
      const input: StockAdjustmentInput = {
        id: createId(),
        createdAt: at,
        businessDate,
        productId: line.product.id,
        productName: line.product.name,
        reason: "comptage",
        baseDelta: line.delta,
        quantity: Math.abs(line.delta),
        unitName: line.product.baseUnitName,
        factor: 1,
        note: note.trim(),
        sellerId: seller.id,
        sellerName: seller.name,
        countId,
        expectedBase: line.expected,
        countedBase: line.counted,
      };
      const message = validateAdjustment(input);
      if (message) throw new Error(message);
      ops.push(op("stock.adjustment", input, at));
    });
  await commitOperations(ops);
  return { counted: lines.length, adjusted: ops.length };
}

/** Records the end-of-day check. Owner only (the server refuses it from a till). */
export async function saveDayClosing(input: DayClosing): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error("Date invalide.");
  for (const [method, amount] of Object.entries(input.counted)) {
    if (!Number.isInteger(amount) || amount < 0) throw new Error(`Montant invalide pour ${method}.`);
  }
  await commitOperations([op("day.close", input, input.createdAt)]);
}

/** A new product and its opening stock, written together or not at all. */
export async function saveProductWithStock(input: ProductInput, entry: StockEntryInput | null): Promise<void> {
  const message = validateProduct(input);
  if (message) throw new Error(message);
  if (entry) {
    const entryMessage = validateStockEntry(entry);
    if (entryMessage) throw new Error(entryMessage);
  }
  const barcode = input.barcode.trim();
  if (barcode) {
    const clash = await db.products.filter((product) => product.barcode === barcode && product.id !== input.id && !product.archived).first();
    if (clash) throw new Error(`Ce code-barres est déjà utilisé par ${clash.name}.`);
  }
  const ops = [op("product.upsert", { ...input, barcode }, input.updatedAt)];
  if (entry) ops.push(op("stock.entry", entry, entry.createdAt));
  await commitOperations(ops);
}

/**
 * Records a delivery note: its lines, and the supplier if it is new, in one write.
 * A supplier typed with a different case or accents reuses the known spelling.
 */
export async function saveDelivery(entries: StockEntryInput[]): Promise<void> {
  if (!entries.length) return;
  for (const entry of entries) {
    const message = validateStockEntry(entry);
    if (message) throw new Error(message);
  }
  const known = await db.suppliers.toArray();
  const name = canonicalSupplierName(entries[0].supplierName, supplierNames(known, []));
  const id = supplierId(name);
  const ops: SyncOperation[] = [];
  if (!known.some((supplier) => supplier.id === id && !supplier.archived)) {
    ops.push(op("supplier.upsert", { id, name, updatedAt: entries[0].createdAt, archived: false } satisfies Supplier, entries[0].createdAt));
  }
  for (const entry of entries) ops.push(op("stock.entry", { ...entry, supplierName: name, supplierId: id }, entry.createdAt));
  await commitOperations(ops);
}

/** Fills in the purchase price of an entry recorded without one. The average cost is recomputed on replay. */
export async function saveStockCost(entryId: string, purchaseCost: number, seller: { id: string; name: string }): Promise<void> {
  if (!Number.isInteger(purchaseCost) || purchaseCost < 0) throw new Error("Le prix d'achat doit être un nombre entier de francs CFA.");
  const entry = await db.stockEntries.get(entryId);
  if (!entry) throw new Error("Entrée introuvable.");
  if (!entry.costMissing) throw new Error("Cette entrée a déjà un prix d'achat.");
  const now = new Date().toISOString();
  const input: StockCostInput = { id: createId(), createdAt: now, entryId, purchaseCost, sellerId: seller.id, sellerName: seller.name };
  await commitOperations([op("stock.cost", input, now, input.id)]);
}

export async function saveCustomer(customer: Customer): Promise<void> {
  if (!customer.name.trim()) throw new Error("Indiquez le nom du client.");
  await commitOperation(op("customer.upsert", customer, customer.updatedAt));
}

export async function saveStockEntry(input: StockEntryInput): Promise<void> {
  const message = validateStockEntry(input);
  if (message) throw new Error(message);
  await commitOperation(op("stock.entry", input, input.createdAt));
}

export async function saveSale(input: SaleInput): Promise<void> {
  await commitOperation(op("sale.create", input, input.createdAt));
}

export async function saveRepayment(input: Repayment): Promise<void> {
  await commitOperation(op("repayment.create", input, input.createdAt));
}

export async function getCursor(): Promise<number> {
  const row = await db.meta.get("cursor");
  return row ? Number(row.value) || 0 : 0;
}

export async function customerBalanceNow(customerId: string): Promise<number> {
  const state = reduceAll(await db.operations.toArray());
  return customerBalance(state, customerId);
}
