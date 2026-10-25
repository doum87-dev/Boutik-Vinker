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
  | "sale.create"
  | "repayment.create";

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
  /** Small square image of the shop, as a data URL. */
  logo?: string;
  updatedAt: string;
}

export interface Seller {
  id: string;
  name: string;
  pin: string;
  role: "owner" | "seller";
  active: boolean;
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
  lowStockThreshold: number;
  units: ProductUnit[];
  updatedAt: string;
  archived: boolean;
}

export interface Product extends ProductInput {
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
  purchaseCost: number;
  expiryDate: string | null;
  sellerId: string;
  sellerName: string;
}

export interface StockEntry extends StockEntryInput {
  baseQuantity: number;
  totalCost: number;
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
  lineTotal: number;
  lineCost: number;
}

export interface SaleInput {
  id: string;
  createdAt: string;
  sellerId: string;
  sellerName: string;
  paymentMethod: PaymentMethod;
  customerId: string | null;
  customerName: string | null;
  lines: SaleLineInput[];
}

export interface Sale extends Omit<SaleInput, "lines"> {
  lines: SaleLine[];
  total: number;
  cost: number;
  profit: number;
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
  stockEntries: Record<string, StockEntry>;
  sales: Record<string, Sale>;
  repayments: Record<string, Repayment>;
  lots: Record<string, Lot>;
}

export function paymentLabel(method: PaymentMethod): string {
  if (method === "credit") return CREDIT_METHOD.label;
  return PAYMENT_METHODS.find((item) => item.id === method)?.label ?? method;
}
