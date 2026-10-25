import { customerBalance, reduceAll } from "../domain/reduce";
import { createId } from "../domain/id";
import { aggregateBase, assertEnoughStock, StockError } from "../domain/stock";
import { toBaseQuantity } from "../domain/units";
import type {
  AppState,
  Customer,
  ProductInput,
  Repayment,
  SaleInput,
  Seller,
  Settings,
  StockEntryInput,
  SyncOperation,
} from "../domain/types";
import { validatePin, validateProduct, validateSale, validateStockEntry } from "../domain/validate";
import { getDeviceId } from "../sync/config";
import { db } from "./db";

export { StockError };

export async function commitOperation(op: SyncOperation): Promise<void> {
  await db.transaction("rw", [db.operations, db.products, db.sales, db.stockEntries, db.customers, db.repayments, db.sellers, db.settings, db.lots, db.meta], async () => {
    const existing = await db.operations.get(op.id);
    if (existing) return;
    if (op.type === "sale.create") await assertSaleInTransaction(op.payload as SaleInput);
    if (op.type === "repayment.create") await assertRepaymentInTransaction(op.payload as Repayment);
    await db.operations.add({ ...op, synced: false, seq: null });
    await writeProjections(reduceAll(await db.operations.toArray()));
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
  await db.repayments.clear();
  await db.sellers.clear();
  await db.settings.clear();
  await db.lots.clear();
  const products = Object.values(state.products);
  const sales = Object.values(state.sales);
  const entries = Object.values(state.stockEntries);
  const customers = Object.values(state.customers);
  const repayments = Object.values(state.repayments);
  const sellers = Object.values(state.sellers);
  const lots = Object.values(state.lots);
  if (products.length) await db.products.bulkAdd(products);
  if (sales.length) await db.sales.bulkAdd(sales);
  if (entries.length) await db.stockEntries.bulkAdd(entries);
  if (customers.length) await db.customers.bulkAdd(customers);
  if (repayments.length) await db.repayments.bulkAdd(repayments);
  if (sellers.length) await db.sellers.bulkAdd(sellers);
  if (lots.length) await db.lots.bulkAdd(lots);
  if (state.settings) await db.settings.put(state.settings);
}

export async function rebuildProjections(): Promise<void> {
  await db.transaction("rw", [db.operations, db.products, db.sales, db.stockEntries, db.customers, db.repayments, db.sellers, db.settings, db.lots, db.meta], async () => {
    const ops = await db.operations.toArray();
    await writeProjections(reduceAll(ops));
  });
}

export async function importOperations(ops: SyncOperation[]): Promise<void> {
  await db.transaction("rw", [db.operations, db.products, db.sales, db.stockEntries, db.customers, db.repayments, db.sellers, db.settings, db.lots, db.meta], async () => {
    for (const op of ops) {
      const existing = await db.operations.get(op.id);
      if (!existing) await db.operations.add({ ...op, synced: false, seq: null });
    }
    await writeProjections(reduceAll(await db.operations.toArray()));
  });
}

function op(type: SyncOperation["type"], payload: unknown, createdAt: string): SyncOperation {
  return { id: createId(), type, payload, createdAt, deviceId: getDeviceId() };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await commitOperation(op("settings.upsert", settings, settings.updatedAt));
}

export async function saveSeller(seller: Seller): Promise<void> {
  const pinError = validatePin(seller.pin);
  if (pinError) throw new Error(pinError);
  if (!seller.name.trim()) throw new Error("Indiquez le nom.");
  await commitOperation(op("seller.upsert", seller, seller.updatedAt));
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

const projectionTables = [db.operations, db.products, db.sales, db.stockEntries, db.customers, db.repayments, db.sellers, db.settings, db.lots, db.meta];

export async function saveProducts(inputs: ProductInput[]): Promise<void> {
  if (!inputs.length) return;
  for (const input of inputs) {
    const message = validateProduct(input);
    if (message) throw new Error(`${input.name} : ${message}`);
  }
  await db.transaction("rw", projectionTables, async () => {
    const stored = await db.products.toArray();
    const barcodes = new Map(
      stored.filter((product) => product.barcode && !product.archived).map((product) => [product.barcode, product]),
    );
    const batch = new Set<string>();
    for (const input of inputs) {
      const code = input.barcode.trim();
      if (!code) continue;
      const clash = barcodes.get(code);
      if ((clash && clash.id !== input.id) || batch.has(code)) {
        throw new Error(clash ? `Ce code-barres est déjà utilisé par ${clash.name}.` : `Le code-barres ${code} est en double dans le fichier.`);
      }
      batch.add(code);
    }
    for (const input of inputs) {
      const operation = op("product.upsert", { ...input, name: input.name.trim(), barcode: input.barcode.trim() }, input.updatedAt);
      const existing = await db.operations.get(operation.id);
      if (!existing) await db.operations.add({ ...operation, synced: false, seq: null });
    }
    await writeProjections(reduceAll(await db.operations.toArray()));
  });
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
