import { beforeEach, describe, expect, test } from "vitest";
import { db } from "../db/db";
import { clearAll, expectSameAsReplay } from "../db/projectionKit";
import type { ProductInput, StockEntryInput, SyncOperation } from "../domain/types";
import type { PullResult, SyncBackend } from "./backend";
import { syncWithBackend } from "./engine";
import { createMemoryBackend } from "./memoryBackend";

const at = (seconds: number) => new Date(Date.UTC(2026, 9, 1, 8, 0, 0) + seconds * 1000).toISOString();
const product = (i: number): ProductInput => ({ id: `p${i}`, name: `Produit ${i}`, category: "Autre", barcode: "", baseUnitName: "pièce", lowStockThreshold: 5, units: [{ id: `u${i}`, name: "pièce", factor: 1, salePrice: 500 }], updatedAt: at(0), archived: false });
const entry = (i: number): StockEntryInput => ({ id: `e${i}`, createdAt: at(1), businessDate: "2026-10-01", productId: `p${i}`, productName: `Produit ${i}`, supplierName: "F", unitId: `u${i}`, unitName: "pièce", factor: 1, quantity: 10, purchaseCost: 200, expiryDate: null, sellerId: "s", sellerName: "S" });
const op = (id: string, type: SyncOperation["type"], payload: unknown, seconds: number): SyncOperation => ({ id, type, payload, createdAt: at(seconds), deviceId: "other" });

/** 12 operations from another device: 6 products, each with its stock entry. */
const remote = () => Array.from({ length: 6 }, (_, i) => [op(`po${i}`, "product.upsert", product(i), i * 2), op(`eo${i}`, "stock.entry", entry(i), i * 2 + 1)]).flat();

beforeEach(clearAll);

describe("synchronisation par lots", () => {
  test("une caisse neuve rattrape un long journal en plusieurs lots, en un seul passage", async () => {
    const backend = createMemoryBackend({ pullLimit: 5 });
    await backend.push(remote());
    const result = await syncWithBackend(backend);
    expect(result.pulled).toBe(12);
    expect(backend.pulls()).toBe(3); // 5 + 5 + 2
    expect(await db.operations.count()).toBe(12);
    expect((await db.meta.get("cursor"))?.value).toBe("12");
    expect((await db.products.get("p5"))?.stockBase).toBe(10);
    await expectSameAsReplay();
  });

  test("un journal qui tient dans un lot se règle en une seule demande", async () => {
    const backend = createMemoryBackend({ pullLimit: 500 });
    await backend.push(remote());
    await syncWithBackend(backend);
    expect(backend.pulls()).toBe(1);
    expect(await db.operations.count()).toBe(12);
  });

  test("la progression est annoncée à chaque lot", async () => {
    const backend = createMemoryBackend({ pullLimit: 5 });
    await backend.push(remote());
    const seen: number[] = [];
    await syncWithBackend(backend, (received) => seen.push(received));
    expect(seen).toEqual([5, 10, 12]);
  });

  test("une deuxième synchro ne redemande rien de ce qui est déjà là", async () => {
    const backend = createMemoryBackend({ pullLimit: 5 });
    await backend.push(remote());
    await syncWithBackend(backend);
    const before = backend.pulls();
    const second = await syncWithBackend(backend);
    expect(second.pulled).toBe(0);
    expect(backend.pulls()).toBe(before + 1);
  });

  test("un lot entièrement filtré par le serveur (vide mais « il en reste ») ne bloque pas la suite", async () => {
    const real = createMemoryBackend();
    await real.push(remote());
    const all = real.all();
    // Le serveur renvoie 4 lots : 2 opérations, puis 2 lots vides (opérations retenues), puis le reste.
    const pages: PullResult[] = [
      { operations: all.slice(0, 2), lastSeq: 2, hasMore: true },
      { operations: [], lastSeq: 6, hasMore: true },
      { operations: [], lastSeq: 10, hasMore: true },
      { operations: all.slice(10), lastSeq: 12, hasMore: false },
    ];
    let call = 0;
    const filtering: SyncBackend = { push: real.push, pull: async () => pages[call++] };
    const result = await syncWithBackend(filtering);
    expect(call).toBe(4);
    expect(result.pulled).toBe(4);
    expect((await db.meta.get("cursor"))?.value).toBe("12");
  });

  test("un serveur qui dit « il en reste » sans avancer le curseur ne fait pas tourner la synchro sans fin", async () => {
    let calls = 0;
    const stuck: SyncBackend = {
      push: async () => ({ results: [] }),
      pull: async () => {
        calls += 1;
        return { operations: [], lastSeq: 0, hasMore: true };
      },
    };
    await syncWithBackend(stuck);
    expect(calls).toBe(1);
  });

  test("une coupure en plein rattrapage garde les lots reçus et reprend là où elle s'est arrêtée", async () => {
    const real = createMemoryBackend({ pullLimit: 5 });
    await real.push(remote());
    let calls = 0;
    const flaky: SyncBackend = {
      push: real.push,
      pull: async (since) => {
        calls += 1;
        if (calls === 3) throw new Error("réseau coupé");
        return real.pull(since);
      },
    };
    await expect(syncWithBackend(flaky)).rejects.toThrow(/réseau coupé/);
    expect(await db.operations.count()).toBe(10);
    expect((await db.meta.get("cursor"))?.value).toBe("10");
    // Ce qui a été reçu est déjà visible à l'écran, et cohérent.
    expect((await db.products.get("p4"))?.stockBase).toBe(10);
    await expectSameAsReplay();

    const before = real.pulls();
    const resumed = await syncWithBackend(real);
    expect(resumed.pulled).toBe(2); // seulement le reste
    expect(real.pulls()).toBe(before + 1);
    expect(await db.operations.count()).toBe(12);
    await expectSameAsReplay();
  });

  test("ses propres opérations envoyées ne sont pas dupliquées à la réception", async () => {
    const backend = createMemoryBackend({ pullLimit: 3 });
    await db.operations.bulkAdd([
      { ...op("mine1", "product.upsert", product(1), 1), deviceId: "me", synced: false, seq: null },
      { ...op("mine2", "stock.entry", entry(1), 2), deviceId: "me", synced: false, seq: null },
    ]);
    await backend.push(remote());
    await syncWithBackend(backend);
    expect(await db.operations.count()).toBe(14);
    expect(await db.operations.filter((row) => !row.synced).count()).toBe(0);
    expect(await db.operations.where("id").anyOf("mine1", "mine2").count()).toBe(2);
  });
});
