import { expect } from "vitest";
import { reduceAll } from "../domain/reduce";
import type { AppState } from "../domain/types";
import { db } from "./db";
import { resetProjectionCache } from "./repository";

/** Test helpers: compare the stored projections with a full replay of the log. */
export const allTables = () => [db.operations, db.products, db.sales, db.stockEntries, db.stockAdjustments, db.dayClosings, db.repayments, db.ledger, db.customers, db.sellers, db.settings, db.suppliers, db.lots, db.meta];

export async function clearAll(): Promise<void> {
  resetProjectionCache();
  await Promise.all(allTables().map((table) => table.clear()));
}

/** Sorted-key JSON, so two states compare equal whatever the order the keys were inserted in. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item) => (item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item));
}

export async function tablesState(): Promise<AppState> {
  const byId = async <T extends { id: string }>(rows: Promise<T[]>) => Object.fromEntries((await rows).map((row) => [row.id, row]));
  return {
    settings: (await db.settings.get("main")) ?? null,
    sellers: await byId(db.sellers.toArray()),
    products: await byId(db.products.toArray()),
    customers: await byId(db.customers.toArray()),
    suppliers: await byId(db.suppliers.toArray()),
    stockEntries: await byId(db.stockEntries.toArray()),
    adjustments: await byId(db.stockAdjustments.toArray()),
    closings: await byId(db.dayClosings.toArray()),
    sales: await byId(db.sales.toArray()),
    repayments: await byId(db.repayments.toArray()),
    ledger: await byId(db.ledger.toArray()),
    lots: await byId(db.lots.toArray()),
  };
}

/** The stored projections must be exactly what a full replay of the log gives. */
export async function expectSameAsReplay(): Promise<void> {
  const replay = reduceAll(await db.operations.toArray());
  expect(canonical(await tablesState())).toBe(canonical(replay));
}
