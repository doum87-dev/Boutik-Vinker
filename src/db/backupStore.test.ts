import { beforeEach, describe, expect, test } from "vitest";
import { buildBackup, parseBackup } from "../domain/backup";
import type { Customer, ProductInput, SaleInput, SaleVoidInput, Seller, Settings, StockEntryInput } from "../domain/types";
import { db } from "./db";
import { exportBackup, restoreBackup } from "./backupStore";
import { canonical, clearAll, expectSameAsReplay, tablesState } from "./projectionKit";
import { commitOperations, op, saveSale, saveSaleVoid } from "./repository";

const at = (seconds: number) => new Date(Date.UTC(2026, 9, 1, 8, 0, 0) + seconds * 1000).toISOString();
const settings: Settings = { id: "main", storeName: "Supérette Test", creditEnabled: false, expiryAlertDays: 7, updatedAt: at(0) };
const owner = { id: "owner", name: "Awa", pin: "pbkdf2$1$c2FsdA==$aGFzaA==", pinLength: 6, role: "owner", active: true, updatedAt: at(0) } as Seller;
const customer: Customer = { id: "c1", name: "Awa", phone: "", note: "", updatedAt: at(0), archived: false };
const product = (i: number): ProductInput => ({ id: `p${i}`, name: `Produit ${i}`, category: "Autre", barcode: "", baseUnitName: "pièce", lowStockThreshold: 5, units: [{ id: `u${i}`, name: "pièce", factor: 1, salePrice: 500 }], updatedAt: at(0), archived: false });
const entry = (i: number): StockEntryInput => ({ id: `e${i}`, createdAt: at(1), businessDate: "2026-10-01", productId: `p${i}`, productName: `Produit ${i}`, supplierName: "F", unitId: `u${i}`, unitName: "pièce", factor: 1, quantity: 100, purchaseCost: 300, expiryDate: null, sellerId: "owner", sellerName: "Awa" });
const sale = (id: string, seconds: number, discount?: number): SaleInput => ({ id, createdAt: at(seconds), sellerId: "owner", sellerName: "Awa", paymentMethod: "especes", customerId: null, customerName: null, lines: [{ productId: "p0", productName: "Produit 0", unitId: "u0", unitName: "pièce", factor: 1, quantity: 4, unitPrice: 500 }], ...(discount ? { discount, discountReason: "Fidèle", discountById: "owner", discountByName: "Awa" } : {}) });
const cancel = (saleId: string, seconds: number): SaleVoidInput => ({ id: `v-${saleId}`, createdAt: at(seconds), saleId, reason: "Erreur de saisie", restock: true, sellerId: "owner", sellerName: "Awa" });

/** A shop with a bit of everything: catalogue, stock, sales, a discount, a cancelled sale. */
async function livedInShop() {
  await commitOperations([
    op("settings.upsert", settings, at(0), "set"), op("seller.upsert", owner, at(0), "so"), op("customer.upsert", customer, at(0), "cu"),
    op("product.upsert", product(0), at(0), "p0"), op("product.upsert", product(1), at(0), "p1"),
    op("stock.entry", entry(0), at(1), "e0"), op("stock.entry", entry(1), at(1), "e1"),
  ]);
  await saveSale(sale("s1", 100));
  await saveSale(sale("s2", 110, 200));
  await saveSale(sale("s3", 120));
  await saveSaleVoid(cancel("s2", 200));
}

beforeEach(clearAll);

describe("sauvegarde et restauration", () => {
  test("une boutique perdue est reconstruite à l'identique depuis le fichier", async () => {
    await livedInShop();
    const before = canonical(await tablesState());
    const file = JSON.stringify(await exportBackup(new Date("2026-11-01T10:00:00Z")));

    await clearAll(); // l'ordinateur est remplacé : base vide
    expect(await db.operations.count()).toBe(0);

    const parsed = parseBackup(file);
    if (!parsed.ok) throw new Error(parsed.error);
    const result = await restoreBackup(parsed.backup);
    expect(result.added).toBe(parsed.backup.operations.length);
    expect(canonical(await tablesState())).toBe(before);
    await expectSameAsReplay();
    // les ventes, la remise et l'annulation sont revenues
    expect((await db.sales.get("s2"))?.voided?.reason).toBe("Erreur de saisie");
    expect((await db.sales.get("s2"))?.discount).toBe(200);
    expect((await db.products.get("p0"))?.stockBase).toBe(100 - 4 - 4);
  });

  test("restaurer deux fois ne duplique rien", async () => {
    await livedInShop();
    const backup = await exportBackup();
    await clearAll();
    await restoreBackup(backup);
    const count = await db.operations.count();
    const second = await restoreBackup(backup);
    expect(second.added).toBe(0);
    expect(await db.operations.count()).toBe(count);
    await expectSameAsReplay();
  });

  test("restaurer une ancienne sauvegarde sur un appareil qui a continué ne retire rien", async () => {
    await livedInShop();
    const old = await exportBackup();
    await saveSale(sale("s4", 300)); // vente faite après la sauvegarde
    const result = await restoreBackup(old);
    expect(result.added).toBe(0);
    expect(await db.sales.get("s4")).toBeDefined();
    await expectSameAsReplay();
  });

  test("restaurer ajoute seulement ce qui manque à l'appareil", async () => {
    await livedInShop();
    const full = await exportBackup();
    const partial = buildBackup(full.operations.filter((item) => item.id !== "e1" && !item.id.startsWith("v-")), "x");
    await clearAll();
    await restoreBackup(partial);
    const result = await restoreBackup(full);
    expect(result.added).toBe(full.operations.length - partial.operations.length);
    await expectSameAsReplay();
    expect((await db.sales.get("s2"))?.voided).toBeDefined();
  });

  test("le fichier garde les codes protégés, jamais en clair, et le nom de la boutique", async () => {
    await livedInShop();
    const backup = await exportBackup();
    expect(backup.shopName).toBe("Supérette Test");
    const text = JSON.stringify(backup);
    expect(text).toContain("pbkdf2$");
    expect(backup.operations.every((item) => !("seq" in item) && !("synced" in item))).toBe(true);
  });

  test("une base vide donne une sauvegarde vide mais valide", async () => {
    const backup = await exportBackup();
    expect(backup.operations).toEqual([]);
    expect(parseBackup(JSON.stringify(backup)).ok).toBe(true);
  });
});
