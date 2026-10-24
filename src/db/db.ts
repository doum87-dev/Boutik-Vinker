import Dexie, { type Table } from "dexie";
import type {
  Customer,
  Lot,
  Product,
  Repayment,
  Sale,
  Seller,
  Settings,
  StockEntry,
  StoredOperation,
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
  repayments!: Table<Repayment, string>;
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
  }
}

export const db = new BoutikDB();

export const projectionTables = [
  db.products,
  db.sales,
  db.stockEntries,
  db.customers,
  db.repayments,
  db.sellers,
  db.settings,
  db.lots,
  db.operations,
  db.meta,
];
