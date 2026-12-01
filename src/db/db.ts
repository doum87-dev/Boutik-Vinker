import Dexie, { type Table } from "dexie";
import type {
  Customer,
  DayClosing,
  LedgerEntry,
  Lot,
  Product,
  Repayment,
  Sale,
  Seller,
  Settings,
  StockEntry,
  StockAdjustment,
  StoredOperation,
  Supplier,
} from "../domain/types";

export interface MetaRow {
  key: string;
  value: string;
}

export class BoutikDB extends Dexie {
  products!: Table<Product, string>;
  sales!: Table<Sale, string>;
  stockEntries!: Table<StockEntry, string>;
  customers!: Table<Customer, string>;
  suppliers!: Table<Supplier, string>;
  stockAdjustments!: Table<StockAdjustment, string>;
  dayClosings!: Table<DayClosing, string>;
  repayments!: Table<Repayment, string>;
  ledger!: Table<LedgerEntry, string>;
  sellers!: Table<Seller, string>;
  settings!: Table<Settings, string>;
  lots!: Table<Lot, string>;
  operations!: Table<StoredOperation, string>;
  meta!: Table<MetaRow, string>;

  constructor(name = "boutik-vinker") {
    super(name);
    this.version(1).stores({
      products: "id, name, barcode, category, updatedAt",
      sales: "id, createdAt, sellerId, paymentMethod",
      stockEntries: "id, productId, createdAt, businessDate, expiryDate",
      customers: "id, name",
      repayments: "id, customerId, createdAt",
      sellers: "id, role",
      settings: "id",
      lots: "id, productId, expiryDate",
      operations: "id, createdAt, synced, seq",
      meta: "key",
    });
    this.version(2).stores({ suppliers: "id, name" });
    this.version(3).stores({ stockAdjustments: "id, productId, createdAt, reason" });
    this.version(4).stores({ dayClosings: "id, date" });
    this.version(5).stores({ ledger: "id, date, kind" });
  }
}

export const db = new BoutikDB();

export const projectionTables = [
  db.products,
  db.sales,
  db.stockEntries,
  db.customers,
  db.suppliers,
  db.stockAdjustments,
  db.dayClosings,
  db.repayments,
  db.ledger,
  db.sellers,
  db.settings,
  db.lots,
  db.operations,
  db.meta,
];
