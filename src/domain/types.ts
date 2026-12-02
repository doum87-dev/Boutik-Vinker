export const PAYMENT_METHODS = [
  { id: "especes", label: "Espèces" },
  { id: "orange_money", label: "Orange Money" },
  { id: "mtn_momo", label: "MTN MoMo" },
  { id: "moov_money", label: "Moov Money" },
  { id: "wave", label: "Wave" },
] as const;

export const CREDIT_METHOD = { id: "credit", label: "Crédit" } as const;

export type CashMethod = (typeof PAYMENT_METHODS)[number]["id"];
export type PaymentMethod = CashMethod | "credit";

export const CATEGORIES = [
  "Boissons",
  "Épicerie",
  "Produits laitiers",
  "Huiles & condiments",
  "Hygiène",
  "Sucreries",
  "Autre",
] as const;

export type OperationType =
  | "settings.upsert"
  | "seller.upsert"
  | "product.upsert"
  | "customer.upsert"
  | "stock.entry"
  | "stock.cost"
  | "stock.adjustment"
  | "day.close"
  | "supplier.upsert"
  | "sale.create"
  | "sale.void"
  | "repayment.create"
  | "ledger.create"
  | "ledger.void";

export interface SyncOperation<T = unknown> {
  id: string;
  type: OperationType;
  payload: T;
  createdAt: string;
  deviceId: string;
}

export interface StoredOperation extends SyncOperation {
  synced: boolean;
  seq: number | null;
}

export interface Settings {
  id: "main";
  storeName: string;
  creditEnabled: boolean;
  expiryAlertDays: number;
  /** Default alert threshold per category, for products that do not set their own. */
  categoryThresholds?: Record<string, number>;
  /** Small square image of the shop, as a data URL. */
  logo?: string;
  updatedAt: string;
}

export interface Seller {
  id: string;
  name: string;
  pin: string;
  /** Digits in the code: 6 for a code set after the change; missing means an older 4-digit code. */
  pinLength?: number;
  role: "owner" | "seller";
  active: boolean;
  /** Rights the administrator took away from this owner (see domain/permissions). Missing: everything is allowed. */
  permissions?: Partial<Record<"discount" | "voidSale" | "products" | "stock" | "expenses" | "expenseAdd" | "expenseVoid" | "fundsAdd" | "fundsVoid" | "loansAdd" | "loanPay" | "loansVoid" | "reports" | "sellers" | "settings", boolean>>;
  updatedAt: string;
}

export interface ProductUnit {
  id: string;
  name: string;
  factor: number;
  salePrice: number;
}

export interface ProductInput {
  id: string;
  name: string;
  category: string;
  barcode: string;
  baseUnitName: string;
  /** Alert threshold of this product. `null` = use the category default (then the general one). */
  lowStockThreshold: number | null;
  units: ProductUnit[];
  updatedAt: string;
  archived: boolean;
  /** Who last saved this product, for the audit trail. */
  updatedBy?: { id: string; name: string };
}

export interface Product extends Omit<ProductInput, "lowStockThreshold"> {
  /** The threshold in force: the product's own, else its category's, else the general one. */
  lowStockThreshold: number;
  /** What was set on the product itself (`null` when it follows the category). */
  thresholdOverride: number | null;
  stockBase: number;
  avgCost: number;
}

export interface StockEntryInput {
  id: string;
  createdAt: string;
  businessDate: string;
  productId: string;
  productName: string;
  supplierName: string;
  unitId: string;
  unitName: string;
  factor: number;
  quantity: number;
  /** Cost per entered unit in F CFA. `null` when unknown: the average cost is left untouched. */
  purchaseCost: number | null;
  expiryDate: string | null;
  sellerId: string;
  sellerName: string;
  /** Groups the lines of one delivery note. */
  deliveryId?: string;
  supplierId?: string;
}

export interface StockEntry extends StockEntryInput {
  baseQuantity: number;
  totalCost: number;
  /** True when the purchase price was not given. */
  costMissing: boolean;
}

/** Fills in the purchase price of an entry that was recorded without one. */
export interface StockCostInput {
  id: string;
  createdAt: string;
  entryId: string;
  purchaseCost: number;
  sellerId: string;
  sellerName: string;
}

export const ADJUSTMENT_REASONS = [
  { id: "casse", label: "Casse" },
  { id: "perte", label: "Perte" },
  { id: "vol", label: "Vol" },
  { id: "usage_perso", label: "Usage personnel" },
  { id: "don", label: "Don" },
  { id: "correction", label: "Correction" },
  { id: "comptage", label: "Comptage" },
] as const;

export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number]["id"];

export function reasonLabel(reason: string): string {
  return ADJUSTMENT_REASONS.find((item) => item.id === reason)?.label ?? reason;
}

/** A stock removal (loss, theft, gift…) or a correction. The delta is in base units: negative takes stock out. */
export interface StockAdjustmentInput {
  id: string;
  createdAt: string;
  businessDate: string;
  productId: string;
  productName: string;
  reason: AdjustmentReason;
  baseDelta: number;
  /** As entered, for display: always positive. */
  quantity: number;
  unitName: string;
  factor: number;
  note: string;
  sellerId: string;
  sellerName: string;
  /** Lines of one physical count share this id, with what was expected and counted. */
  countId?: string;
  expectedBase?: number;
  countedBase?: number;
}

export interface StockAdjustment extends StockAdjustmentInput {
  /** Value at the average cost of the moment, always positive (what was lost or gained). */
  cost: number;
}

/** The end-of-day check: what the till should hold per payment method, what was counted, and which mobile transactions were ticked. */
export interface DayClosing {
  id: string;
  createdAt: string;
  /** The business day checked, as yyyy-mm-dd. */
  date: string;
  expected: Record<string, number>;
  counted: Record<string, number>;
  checkedSaleIds: string[];
  note: string;
  sellerId: string;
  sellerName: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string;
  updatedAt: string;
  archived: boolean;
}

export interface SaleLineInput {
  productId: string;
  productName: string;
  unitId: string;
  unitName: string;
  factor: number;
  quantity: number;
  unitPrice: number;
}

export interface SaleLine extends SaleLineInput {
  baseQuantity: number;
  /** What the line brings in, after its share of the ticket discount. */
  lineTotal: number;
  lineCost: number;
  /** This line's share of the ticket discount, in F CFA (absent when there is none). */
  lineDiscount?: number;
}

export interface SaleInput {
  id: string;
  createdAt: string;
  sellerId: string;
  sellerName: string;
  paymentMethod: PaymentMethod;
  /** Mobile money transaction reference, to match against the operator's statement. */
  paymentRef?: string;
  customerId: string | null;
  customerName: string | null;
  lines: SaleLineInput[];
  /** Discount on the whole ticket, in whole F CFA. Owner only: it needs a reason and the owner who granted it. */
  discount?: number;
  discountReason?: string;
  discountById?: string;
  discountByName?: string;
}

/** Cancelling a sale or taking goods back. Owner only; the sale stays in the log, marked as cancelled. */
export interface SaleVoidInput {
  id: string;
  createdAt: string;
  saleId: string;
  reason: string;
  /** Put the goods back in stock (false when they cannot be sold again). */
  restock: boolean;
  sellerId: string;
  sellerName: string;
}

export interface SaleVoid {
  id: string;
  at: string;
  reason: string;
  restock: boolean;
  byId: string;
  byName: string;
}

export interface Sale extends Omit<SaleInput, "lines"> {
  lines: SaleLine[];
  /** Net total: the lines minus the discount. */
  total: number;
  cost: number;
  profit: number;
  /** Total before the discount. */
  grossTotal: number;
  /** Set once the sale has been cancelled. A cancelled sale counts for nothing: revenue, profit, closing, credit. */
  voided?: SaleVoid;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  note: string;
  updatedAt: string;
  archived: boolean;
}

export interface Repayment {
  id: string;
  createdAt: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentMethod: CashMethod;
  sellerId: string;
  sellerName: string;
}

/** What a ledger line is: a charge, money put in by the owner, a loan received, or a loan instalment paid back. */
export type LedgerKind = "expense" | "capital" | "loan" | "loan_payment";

export interface LedgerEntryInput {
  id: string;
  createdAt: string;
  /** The day the money moved (YYYY-MM-DD, Abidjan), which may be earlier than the day it was typed in. */
  date: string;
  kind: LedgerKind;
  amount: number;
  paymentMethod: CashMethod;
  /** Expense category; empty for the other kinds. */
  category: string;
  label: string;
  /** Who was paid (expense, instalment) or who lent / put the money in (loan, capital). */
  party: string;
  /** For a loan_payment: the loan it pays back. */
  loanId?: string;
  sellerId: string;
  sellerName: string;
}

export interface LedgerVoidInput {
  id: string;
  createdAt: string;
  entryId: string;
  reason: string;
  sellerId: string;
  sellerName: string;
}

export interface LedgerEntry extends LedgerEntryInput {
  /** Set once cancelled: a cancelled line counts for nothing but stays visible. */
  voided?: { id: string; at: string; reason: string; byId: string; byName: string };
}

export interface Lot {
  id: string;
  productId: string;
  productName: string;
  supplierName: string;
  expiryDate: string | null;
  remainingBase: number;
  receivedBase: number;
}

export interface AppState {
  settings: Settings | null;
  sellers: Record<string, Seller>;
  products: Record<string, Product>;
  customers: Record<string, Customer>;
  suppliers: Record<string, Supplier>;
  stockEntries: Record<string, StockEntry>;
  adjustments: Record<string, StockAdjustment>;
  closings: Record<string, DayClosing>;
  sales: Record<string, Sale>;
  repayments: Record<string, Repayment>;
  ledger: Record<string, LedgerEntry>;
  lots: Record<string, Lot>;
}

export function paymentLabel(method: PaymentMethod): string {
  if (method === "credit") return CREDIT_METHOD.label;
  return PAYMENT_METHODS.find((item) => item.id === method)?.label ?? method;
}
