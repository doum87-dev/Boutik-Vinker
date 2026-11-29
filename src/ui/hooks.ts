import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";

export function useProducts() {
  return useLiveQuery(async () => {
    const rows = await db.products.toArray();
    return rows.filter((product) => !product.archived).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, []);
}

export function useSales() {
  return useLiveQuery(() => db.sales.toArray(), []);
}

export function useEntries() {
  return useLiveQuery(() => db.stockEntries.toArray(), []);
}

export function useCustomers() {
  return useLiveQuery(async () => {
    const rows = await db.customers.toArray();
    return rows.filter((customer) => !customer.archived).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, []);
}

export function useSellers() {
  return useLiveQuery(() => db.sellers.toArray(), []);
}

export function useLots() {
  return useLiveQuery(() => db.lots.toArray(), []);
}

export function useSettingsRow() {
  return useLiveQuery(() => db.settings.get("main"), []);
}

export function useSuppliers() {
  return useLiveQuery(() => db.suppliers.toArray(), []);
}

export function useAdjustments() {
  return useLiveQuery(() => db.stockAdjustments.toArray(), []);
}
