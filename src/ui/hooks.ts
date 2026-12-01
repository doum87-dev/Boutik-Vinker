import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { db } from "../db/db";

export function useProducts() {
  return useLiveQuery(async () => {
    const rows = await db.products.toArray();
    return rows.filter((product) => !product.archived).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, []);
}

/** Every sale, cancelled ones included: for ticket lists, the audit trail and the closing check. */
export function useAllSales() {
  return useLiveQuery(() => db.sales.toArray(), []);
}

/**
 * The sales that count. A cancelled sale is left out here, so every total, ranking, report and
 * stock-rotation figure built from this hook ignores it without each screen having to remember.
 */
export function useSales() {
  const all = useAllSales();
  return useMemo(() => all?.filter((sale) => !sale.voided), [all]);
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

/** The shop's expenses, funds and loans, cancelled lines included. The owner's screens only. */
export function useLedger() {
  return useLiveQuery(() => db.ledger.toArray(), []);
}
