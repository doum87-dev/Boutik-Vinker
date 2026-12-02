import type { Table } from "dexie";
import { applyOperation, compareOps, customerBalance, customerBalances, emptyState, INCREMENTAL_TYPES, reduceAll } from "../domain/reduce";
import { createId } from "../domain/id";
import { can, type PermissionId } from "../domain/permissions";
import { addPermission, ledgerKindLabel, loanBalances, validateLedgerEntry, validateLedgerVoid, voidPermission } from "../domain/ledger";
import { aggregateBase, assertEnoughStock, StockError } from "../domain/stock";
import { toBaseQuantity } from "../domain/units";
import type {
  AppState,
  Customer,
  DayClosing,
  LedgerEntryInput,
  LedgerVoidInput,
  ProductInput,
  Repayment,
  Sale,
  SaleInput,
  SaleVoidInput,
  Seller,
  Settings,
  StockAdjustmentInput,
  StockCostInput,
  StockEntryInput,
  StoredOperation,
  Supplier,
  SyncOperation,
} from "../domain/types";
import { canonicalSupplierName, supplierId, supplierNames } from "../domain/suppliers";
import { hashPin, isHashedPin, isWeakPin, LEGACY_PIN_LENGTH, PIN_LENGTH, pinLengthOf } from "../domain/pin";
import { abidjanDateISO } from "../domain/dates";
import { countDifferences } from "../domain/inventory";
import { validateAdjustment, validatePin, validateProduct, validateSale, validateSaleVoid, validateStockEntry } from "../domain/validate";
import { getDeviceId, getDeviceRole } from "../sync/config";
import { db } from "./db";

export { StockError };

/*
 * Projections (the tables the screens read) are derived from the operation log.
 * Replaying the whole log and rewriting every table on each sale costs more and more as the log grows
 * (about 1.6 s per sale at 30 000 operations), so:
 *  - the last computed state is kept in memory (`cache`) next to a marker stored with the tables;
 *  - a sale (or repayment, entry, adjustment) that sorts after every known operation is applied alone,
 *    and only the rows it touches are written;
 *  - any other case replays the log (the result is the reference) but writes only the rows that changed;
 *  - the marker lets the app skip the replay at start-up when nothing changed since the last run.
 * The marker holds the build stamp: a new version of the app always replays once, so a change in the
 * calculation rules is never hidden by old projections.
 */

const MARKER_KEY = "projection";
const BUILD = typeof __APP_BUILD__ === "string" ? __APP_BUILD__ : "dev";

interface Marker {
  build: string;
  /** Number of operations the stored projections were built from. */
  count: number;
  /** The latest operation in (createdAt, id) order. */
  lastAt: string;
  lastId: string;
}

interface Warm {
  state: AppState;
  marker: Marker;
  raw: string;
}

let cache: Warm | null = null;

/** Forgets the in-memory state (tests, or after a failed write). The next call reloads it from the tables. */
export function resetProjectionCache(): void {
  cache = null;
}

type Row = { id: string };
const PROJECTIONS = [
  { key: "products", table: db.products },
  { key: "sales", table: db.sales },
  { key: "stockEntries", table: db.stockEntries },
  { key: "customers", table: db.customers },
  { key: "suppliers", table: db.suppliers },
  { key: "adjustments", table: db.stockAdjustments },
  { key: "closings", table: db.dayClosings },
  { key: "repayments", table: db.repayments },
  { key: "ledger", table: db.ledger },
  { key: "sellers", table: db.sellers },
  { key: "lots", table: db.lots },
] as unknown as { key: Exclude<keyof AppState, "settings">; table: Table<Row, string> }[];

function parseMarker(raw: string | undefined): Marker | null {
  try {
    const value = JSON.parse(raw ?? "") as Partial<Marker>;
    if (typeof value.count === "number" && typeof value.build === "string" && typeof value.lastAt === "string" && typeof value.lastId === "string") return value as Marker;
  } catch {
    /* no usable marker */
  }
  return null;
}

function markerOf(ops: { id: string; createdAt: string }[]): Marker {
  let last: { id: string; createdAt: string } | null = null;
  for (const item of ops) if (!last || compareOps(last, item) < 0) last = item;
  return { build: BUILD, count: ops.length, lastAt: last?.createdAt ?? "", lastId: last?.id ?? "" };
}

async function loadFromTables(): Promise<AppState> {
  const state = emptyState();
  for (const { key, table } of PROJECTIONS) {
    const map: Record<string, Row> = {};
    for (const row of await table.toArray()) map[row.id] = row;
    (state as unknown as Record<string, Record<string, Row>>)[key] = map;
  }
  state.settings = (await db.settings.get("main")) ?? null;
  return state;
}

/**
 * The in-memory state, when it matches what the tables hold (same marker). If another tab or an earlier run
 * wrote the tables, it is reloaded from them. Returns null when the tables carry no trustworthy marker.
 */
async function tablesWarm(): Promise<Warm | null> {
  return db.transaction("r", writeTables(), async () => {
    const raw = (await db.meta.get(MARKER_KEY))?.value;
    if (raw === undefined) {
      cache = null;
      return null;
    }
    if (cache && cache.raw === raw) return cache;
    const marker = parseMarker(raw);
    if (!marker || marker.build !== BUILD) {
      cache = null;
      return null;
    }
    cache = { state: await loadFromTables(), marker, raw };
    return cache;
  });
}

async function storeMarker(state: AppState, marker: Marker): Promise<void> {
  const raw = JSON.stringify(marker);
  await db.meta.put({ key: MARKER_KEY, value: raw });
  cache = { state, marker, raw };
}

function sameRow(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Writes only what differs between two states: new or changed rows are put, vanished rows are deleted. */
async function writeDiff(previous: AppState, next: AppState): Promise<void> {
  for (const { key, table } of PROJECTIONS) {
    const before = previous[key] as Record<string, Row>;
    const after = next[key] as Record<string, Row>;
    const puts: Row[] = [];
    for (const id of Object.keys(after)) if (!(id in before) || !sameRow(before[id], after[id])) puts.push(after[id]);
    const deletes = Object.keys(before).filter((id) => !(id in after));
    if (deletes.length) await table.bulkDelete(deletes);
    if (puts.length) await table.bulkPut(puts);
  }
  if (!sameRow(previous.settings, next.settings)) {
    if (next.settings) await db.settings.put(next.settings);
    else await db.settings.clear();
  }
}

/** Replays the whole log and brings the tables and the marker up to date. `warm` lets it write only the differences. */
async function replayAll(warm: Warm | null): Promise<void> {
  const ops = await db.operations.toArray();
  const next = reduceAll(ops);
  try {
    if (warm) await writeDiff(warm.state, next);
    else await writeProjections(next);
    await storeMarker(next, markerOf(ops));
  } catch (error) {
    cache = null;
    throw error;
  }
}

function touchedProducts(op: SyncOperation): Set<string> {
  const payload = (op.payload ?? {}) as { productId?: string; lines?: { productId: string }[] };
  const ids = new Set<string>();
  if (payload.productId) ids.add(payload.productId);
  for (const line of payload.lines ?? []) ids.add(line.productId);
  return ids;
}

/** Applies one in-order operation to the in-memory state and writes only the rows it changed. */
async function applyIncrementally(warm: Warm, op: SyncOperation): Promise<void> {
  const { state } = warm;
  const touched = touchedProducts(op);
  const lotsBefore = new Map<string, number>();
  for (const lot of Object.values(state.lots)) if (touched.has(lot.productId)) lotsBefore.set(lot.id, lot.remainingBase);
  try {
    applyOperation(state, op);
    const id = (op.payload as { id?: string }).id ?? "";
    const own = op.type === "sale.create" ? state.sales[id] : op.type === "repayment.create" ? state.repayments[id] : op.type === "stock.entry" ? state.stockEntries[id] : state.adjustments[id];
    const products = [...touched].map((productId) => state.products[productId]).filter(Boolean);
    const lots = Object.values(state.lots).filter((lot) => touched.has(lot.productId) && lotsBefore.get(lot.id) !== lot.remainingBase);
    if (products.length) await db.products.bulkPut(products);
    if (lots.length) await db.lots.bulkPut(lots);
    if (own) {
      if (op.type === "sale.create") await db.sales.put(own as Sale);
      else if (op.type === "repayment.create") await db.repayments.put(own as Repayment);
      else if (op.type === "stock.entry") await db.stockEntries.put(own as StoredEntry);
      else await db.stockAdjustments.put(own as StoredAdjustment);
    }
    await storeMarker(state, { build: BUILD, count: warm.marker.count + 1, lastAt: op.createdAt, lastId: op.id });
  } catch (error) {
    cache = null;
    throw error;
  }
}
type StoredEntry = AppState["stockEntries"][string];
type StoredAdjustment = AppState["adjustments"][string];

/**
 * Adds operations to the log and updates the projections, in the caller's transaction.
 * One in-order operation takes the fast path; anything else replays the log.
 */
async function appendAndProject(fresh: SyncOperation[]): Promise<void> {
  const warm = await tablesWarm();
  const countBefore = await db.operations.count();
  await db.operations.bulkAdd(fresh.map((item): StoredOperation => ({ ...item, synced: false, seq: null })));
  const only = fresh.length === 1 ? fresh[0] : null;
  const inOrder = warm !== null && only !== null && warm.marker.count === countBefore && INCREMENTAL_TYPES.has(only.type) && compareOps({ createdAt: warm.marker.lastAt, id: warm.marker.lastId }, only) < 0;
  if (inOrder) await applyIncrementally(warm, only);
  else await replayAll(warm);
}

export async function commitOperation(op: SyncOperation): Promise<void> {
  await db.transaction("rw", writeTables(), async () => {
    const existing = await db.operations.get(op.id);
    if (existing) return;
    if (op.type === "sale.create") await assertSaleInTransaction(op.payload as SaleInput);
    if (op.type === "sale.void") await assertVoidInTransaction(op.payload as SaleVoidInput);
    if (op.type === "repayment.create") await assertRepaymentInTransaction(op.payload as Repayment);
    if (op.type === "ledger.create") await assertLedgerInTransaction(op.payload as LedgerEntryInput);
    if (op.type === "ledger.void") await assertLedgerVoidInTransaction(op.payload as LedgerVoidInput);
    if (op.type === "stock.adjustment") await assertAdjustmentInTransaction(op.payload as StockAdjustmentInput);
    await appendAndProject([op]);
  });
}

function writeTables() {
  return [db.operations, db.products, db.sales, db.stockEntries, db.customers, db.suppliers, db.stockAdjustments, db.dayClosings, db.repayments, db.ledger, db.sellers, db.settings, db.lots, db.meta];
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
    await appendAndProject(fresh);
    return { added: fresh.length };
  });
}

async function assertSaleInTransaction(input: SaleInput): Promise<void> {
  const settings = await db.settings.get("main");
  const message = validateSale(input, Boolean(settings?.creditEnabled));
  if (message) throw new Error(message);
  if (input.discount !== undefined) await assertOwnerActing(input.discountById ?? "", "accorder une remise", "discount");
  const wanted = [...new Set(input.lines.map((line) => line.productId))];
  const byId = new Map((await db.products.bulkGet(wanted)).filter(Boolean).map((product) => [product!.id, product!]));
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

/**
 * Cancelling a sale and granting a discount are the owner's alone. The person must be an active owner in this
 * shop, and the device must not be a till (the server refuses those operations from a till too).
 */
async function assertOwnerActing(sellerId: string, action: string, permission?: PermissionId): Promise<void> {
  const who = sellerId ? await db.sellers.get(sellerId) : undefined;
  if (!who || who.role !== "owner" || !who.active) throw new Error(`Seul le gérant peut ${action}.`);
  if (permission && !can(who, permission)) throw new Error(`Votre compte n'a pas le droit de ${action} : l'administrateur l'a désactivé.`);
  if (getDeviceRole() === "till") throw new Error(`Cette caisse ne peut pas ${action} : utilisez l'appareil du gérant.`);
}

async function assertVoidInTransaction(input: SaleVoidInput): Promise<void> {
  const message = validateSaleVoid(input);
  if (message) throw new Error(message);
  await assertOwnerActing(input.sellerId, "annuler une vente", "voidSale");
  const sale = await db.sales.get(input.saleId);
  if (!sale) throw new Error("Vente introuvable.");
  if (sale.voided) throw new Error("Cette vente est déjà annulée.");
  if (sale.paymentMethod === "credit" && sale.customerId) {
    const balance = customerBalance(await currentState(), sale.customerId);
    if (balance - sale.total < 0) throw new Error("Ce client a déjà remboursé plus que le crédit restant après cette annulation : annulez d'abord ou corrigez ses remboursements.");
  }
}

async function assertLedgerInTransaction(input: LedgerEntryInput): Promise<void> {
  const message = validateLedgerEntry(input);
  if (message) throw new Error(message);
  await assertOwnerActing(input.sellerId, "voir les dépenses", "expenses");
  await assertOwnerActing(input.sellerId, "ajouter ce type de ligne (dépense, fonds, prêt ou remboursement)", addPermission(input.kind));
  if (input.kind === "loan_payment") {
    const loan = (await currentState()).ledger[input.loanId ?? ""];
    if (!loan || loan.kind !== "loan" || loan.voided) throw new Error("Prêt introuvable.");
    const balance = loanBalances(Object.values((await currentState()).ledger)).find((item) => item.loan.id === loan.id);
    if (balance && input.amount > balance.remaining) throw new Error("Le remboursement dépasse ce qui reste à payer sur ce prêt.");
  }
}

async function assertLedgerVoidInTransaction(input: LedgerVoidInput): Promise<void> {
  const message = validateLedgerVoid(input);
  if (message) throw new Error(message);
  await assertOwnerActing(input.sellerId, "voir les dépenses", "expenses");
  const state = await currentState();
  const entry = state.ledger[input.entryId];
  if (!entry) throw new Error("Ligne introuvable.");
  await assertOwnerActing(input.sellerId, "annuler ce type de ligne (dépense, fonds, prêt ou remboursement)", voidPermission(entry.kind));
  if (entry.voided) throw new Error("Cette ligne est déjà annulée.");
  if (entry.kind === "loan" && loanBalances(Object.values(state.ledger)).find((item) => item.loan.id === entry.id)?.paid) {
    throw new Error("Ce prêt a déjà été remboursé en partie : annulez d'abord ses remboursements.");
  }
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
  const balance = customerBalance(await currentState(), input.customerId);
  if (input.amount > balance) throw new Error("Le remboursement dépasse le crédit en cours.");
}

/** Writes the whole state, replacing every projection table. Forgets the marker: the caller stores a new one. */
export async function writeProjections(state: AppState): Promise<void> {
  await db.meta.delete(MARKER_KEY);
  cache = null;
  await db.products.clear();
  await db.sales.clear();
  await db.stockEntries.clear();
  await db.customers.clear();
  await db.suppliers.clear();
  await db.stockAdjustments.clear();
  await db.dayClosings.clear();
  await db.repayments.clear();
  await db.ledger.clear();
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
  const ledger = Object.values(state.ledger);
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
  if (ledger.length) await db.ledger.bulkAdd(ledger);
  if (sellers.length) await db.sellers.bulkAdd(sellers);
  if (lots.length) await db.lots.bulkAdd(lots);
  if (state.settings) await db.settings.put(state.settings);
}

/** Replays the whole log and refreshes the projections (only the rows that changed when the tables are known). */
export async function rebuildProjections(): Promise<void> {
  await db.transaction("rw", writeTables(), async () => {
    await replayAll(await tablesWarm());
  });
}

/**
 * Start-up: skips the replay when the stored projections were built from exactly the operations
 * in the log, by this build of the app. Otherwise replays once. Returns what it did.
 */
export async function ensureProjections(): Promise<"skipped" | "rebuilt"> {
  const current = await db.transaction("r", [db.operations, db.meta], async () => {
    const marker = parseMarker((await db.meta.get(MARKER_KEY))?.value);
    if (!marker || marker.build !== BUILD) return false;
    return marker.count === (await db.operations.count()) && Boolean(await db.operations.get(marker.lastId));
  });
  if (current) return "skipped";
  await rebuildProjections();
  return "rebuilt";
}

/** The current state without replaying the log when the in-memory state is up to date. The result must not be modified. */
async function currentState(): Promise<AppState> {
  const count = await db.operations.count();
  const warm = await tablesWarm();
  if (warm && warm.marker.count === count) return warm.state;
  return reduceAll(await db.operations.toArray());
}

/** Credit balance of every customer who has bought on credit or repaid. */
export async function creditBalances(): Promise<Record<string, number>> {
  return Object.fromEntries(customerBalances(await currentState()));
}

export async function importOperations(ops: SyncOperation[]): Promise<void> {
  await db.transaction("rw", writeTables(), async () => {
    const known = new Set((await db.operations.bulkGet(ops.map((item) => item.id))).filter(Boolean).map((item) => item!.id));
    const fresh = ops.filter((item, index) => !known.has(item.id) && ops.findIndex((other) => other.id === item.id) === index);
    if (fresh.length) await appendAndProject(fresh);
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
  let pinLength = pinLengthOf(seller);
  if (!isHashedPin(pin)) {
    // A new code has six digits. The only four-digit code accepted is an old one being stored hashed (the sign-in
    // upgrade), which says so with pinLength: 4.
    const upgrade = seller.pinLength === LEGACY_PIN_LENGTH && /^\d{4}$/.test(pin);
    pinLength = upgrade ? LEGACY_PIN_LENGTH : PIN_LENGTH;
    const pinError = validatePin(pin, pinLength);
    if (pinError) throw new Error(pinError);
    if (!upgrade && isWeakPin(pin)) throw new Error("Ce code est trop simple. Choisissez-en un autre.");
    pin = await hashPin(pin);
  }
  if (!seller.name.trim()) throw new Error("Indiquez le nom.");
  await commitOperation(op("seller.upsert", { ...seller, pin, pinLength }, seller.updatedAt));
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

/** Cancels a sale or takes the goods back. Owner only; the sale stays in the log, marked as cancelled. */
export async function saveSaleVoid(input: SaleVoidInput): Promise<void> {
  await commitOperation(op("sale.void", input, input.createdAt, input.id));
}

/** A charge, money put in, a loan or a loan instalment. Owner only. */
export async function saveLedgerEntry(input: LedgerEntryInput): Promise<void> {
  await commitOperation(op("ledger.create", input, input.createdAt, input.id));
}

export async function saveLedgerVoid(input: LedgerVoidInput): Promise<void> {
  await commitOperation(op("ledger.void", input, input.createdAt, input.id));
}

/**
 * Fixes the type of a line typed in wrongly (a charge entered as money put in, or the other way round).
 * The log is append-only, so the old line is cancelled and an identical one is written with the right type,
 * both in one transaction: either both exist or neither does. Loans are left out (they have instalments attached).
 */
export async function changeLedgerKind(entryId: string, kind: "expense" | "capital", category: string, label: string, seller: { id: string; name: string }): Promise<void> {
  await db.transaction("rw", writeTables(), async () => {
    const old = (await currentState()).ledger[entryId];
    if (!old) throw new Error("Ligne introuvable.");
    if ((old.kind !== "expense" && old.kind !== "capital") || old.kind === kind) throw new Error("Ce type de ligne ne peut pas être changé.");
    const now = Date.now();
    const voidInput: LedgerVoidInput = {
      id: createId(),
      createdAt: new Date(now).toISOString(),
      entryId,
      reason: `Type corrigé : ${ledgerKindLabel(old.kind)} → ${ledgerKindLabel(kind)}`,
      sellerId: seller.id,
      sellerName: seller.name,
    };
    await assertLedgerVoidInTransaction(voidInput);
    await appendAndProject([op("ledger.void", voidInput, voidInput.createdAt, voidInput.id)]);
    const { voided: _voided, ...base } = old;
    const created: LedgerEntryInput = {
      ...base,
      id: createId(),
      createdAt: new Date(now + 1).toISOString(),
      kind,
      category: kind === "expense" ? category : "",
      label: label.trim(),
      sellerId: seller.id,
      sellerName: seller.name,
    };
    await assertLedgerInTransaction(created);
    await appendAndProject([op("ledger.create", created, created.createdAt, created.id)]);
  });
}

export async function saveRepayment(input: Repayment): Promise<void> {
  await commitOperation(op("repayment.create", input, input.createdAt));
}

export async function getCursor(): Promise<number> {
  const row = await db.meta.get("cursor");
  return row ? Number(row.value) || 0 : 0;
}

export async function customerBalanceNow(customerId: string): Promise<number> {
  return customerBalance(await currentState(), customerId);
}
