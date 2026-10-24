import { beforeEach, describe, expect, test } from "vitest";
import { db } from "../db/db";
import { commitOperation } from "../db/repository";
import { reduceAll } from "../domain/reduce";
import type { ProductInput, SaleInput, StockEntryInput, SyncOperation } from "../domain/types";
import { syncWithBackend } from "./engine";
import { createMemoryBackend } from "./memoryBackend";

describe("file de synchronisation", () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  test("un identifiant déjà appliqué n'est pas dupliqué", async () => {
    const backend = createMemoryBackend();
    const sale = saleOp("sale-1", "device-a", 2);
    const first = await backend.push([productOp(), stockOp(), sale]);
    const retry = await backend.push([sale, stockOp()]);
    expect(first.results.map((item) => item.status)).toEqual(["applied", "applied", "applied"]);
    expect(retry.results.find((item) => item.id === "op-sale-1")?.status).toBe("duplicate");
    expect(backend.all()).toHaveLength(3);
    const again = await backend.pull(0);
    expect(again.operations).toHaveLength(3);
    expect(reduceAll(again.operations).products.eau.stockBase).toBe(8);
  });

  test("deux caisses hors ligne convergent", async () => {
    const server = createMemoryBackend();
    const shared = [productOp(), stockOp()];
    await server.push(shared);
    const phoneA = await server.pull(0);
    const phoneB = await server.pull(0);
    const localA = [...phoneA.operations, saleOp("sale-a", "phone-a", 3)];
    const localB = [...phoneB.operations, saleOp("sale-b", "phone-b", 4)];
    await server.push([saleOp("sale-a", "phone-a", 3)]);
    await server.push([saleOp("sale-a", "phone-a", 3)]);
    await server.push([saleOp("sale-b", "phone-b", 4)]);
    const merged = await server.pull(0);
    const fromA = reduceAll([...localA, ...merged.operations]);
    const fromB = reduceAll([...localB, ...merged.operations]);
    expect(fromA.products.eau.stockBase).toBe(3);
    expect(fromB.products.eau.stockBase).toBe(fromA.products.eau.stockBase);
    expect(Object.keys(fromA.sales).sort()).toEqual(["sale-a", "sale-b"]);
    expect(server.all().filter((op) => op.id === "op-sale-a")).toHaveLength(1);
  });

  test("la file locale survit et ne s'envoie qu'une fois", async () => {
    await commitOperation(productOp());
    await commitOperation(stockOp());
    await commitOperation(saleOp("sale-local", "device", 2));
    expect(await db.products.get("eau")).toMatchObject({ stockBase: 8 });
    expect(await db.operations.filter((operation) => !operation.synced).count()).toBe(3);

    db.close();
    await db.open();
    expect(await db.operations.filter((operation) => !operation.synced).count()).toBe(3);

    const backend = createMemoryBackend();
    await syncWithBackend(backend);
    await syncWithBackend(backend);
    expect(backend.all()).toHaveLength(3);
    expect(await db.operations.filter((operation) => !operation.synced).count()).toBe(0);
    expect((await db.products.get("eau"))?.stockBase).toBe(8);
    expect((await db.sales.get("sale-local"))?.total).toBe(800);
  });

  test("une vente au-delà du stock local est refusée avant d'entrer dans la file", async () => {
    await commitOperation(productOp());
    await commitOperation(stockOp());
    await expect(commitOperation(saleOp("trop", "device", 11))).rejects.toThrow(/Stock insuffisant/);
    expect(await db.operations.count()).toBe(2);
    expect((await db.products.get("eau"))?.stockBase).toBe(10);
  });
});

function productOp(): SyncOperation {
  const payload: ProductInput = {
    id: "eau",
    name: "Eau Awa",
    category: "Boissons",
    barcode: "",
    baseUnitName: "bouteille",
    lowStockThreshold: 2,
    units: [{ id: "bt", name: "bouteille", factor: 1, salePrice: 400 }],
    updatedAt: "2026-10-01T08:00:00.000Z",
    archived: false,
  };
  return { id: "op-eau", type: "product.upsert", payload, createdAt: payload.updatedAt, deviceId: "setup" };
}

function stockOp(): SyncOperation {
  const payload: StockEntryInput = {
    id: "entry-1",
    createdAt: "2026-10-02T08:00:00.000Z",
    businessDate: "2026-10-02",
    productId: "eau",
    productName: "Eau Awa",
    supplierName: "Brasserie",
    unitId: "bt",
    unitName: "bouteille",
    factor: 1,
    quantity: 10,
    purchaseCost: 250,
    expiryDate: null,
    sellerId: "awa",
    sellerName: "Awa",
  };
  return { id: "op-entry-1", type: "stock.entry", payload, createdAt: payload.createdAt, deviceId: "setup" };
}

function saleOp(id: string, deviceId: string, quantity: number): SyncOperation {
  const createdAt = `2026-10-02T10:${id.endsWith("b") ? "05" : "00"}:00.000Z`;
  const payload: SaleInput = {
    id,
    createdAt,
    sellerId: "awa",
    sellerName: "Awa",
    paymentMethod: "especes",
    customerId: null,
    customerName: null,
    lines: [
      {
        productId: "eau",
        productName: "Eau Awa",
        unitId: "bt",
        unitName: "bouteille",
        factor: 1,
        quantity,
        unitPrice: 400,
      },
    ],
  };
  return { id: `op-${id}`, type: "sale.create", payload, createdAt, deviceId };
}
