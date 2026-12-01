import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { getDeviceRole, setDeviceRole } from "../sync/config";
import type { Customer, ProductInput, Repayment, SaleInput, SaleVoidInput, Seller, Settings, StockEntryInput } from "../domain/types";
import { db } from "./db";
import { clearAll, expectSameAsReplay } from "./projectionKit";
import { commitOperations, op, saveRepayment, saveSale, saveSaleVoid } from "./repository";

const at = (seconds: number) => new Date(Date.UTC(2026, 9, 1, 8, 0, 0) + seconds * 1000).toISOString();
const owner: Seller = { id: "owner", name: "Awa", pin: "x", role: "owner", active: true, updatedAt: at(0) } as Seller;
const till: Seller = { id: "till1", name: "Kouamé", pin: "x", role: "seller", active: true, updatedAt: at(0) } as Seller;
const gone: Seller = { id: "gone", name: "Ancien", pin: "x", role: "owner", active: false, updatedAt: at(0) } as Seller;
const settings: Settings = { id: "main", storeName: "Test", creditEnabled: true, expiryAlertDays: 7, updatedAt: at(0) };
const customer: Customer = { id: "c1", name: "Awa", phone: "", note: "", updatedAt: at(0), archived: false };
const product: ProductInput = { id: "p0", name: "Eau", category: "Autre", barcode: "", baseUnitName: "pièce", lowStockThreshold: 5, units: [{ id: "u0", name: "pièce", factor: 1, salePrice: 500 }], updatedAt: at(0), archived: false };
const entry: StockEntryInput = { id: "e0", createdAt: at(1), businessDate: "2026-10-01", productId: "p0", productName: "Eau", supplierName: "F", unitId: "u0", unitName: "pièce", factor: 1, quantity: 50, purchaseCost: 300, expiryDate: null, sellerId: "owner", sellerName: "Awa" };

const sale = (id: string, seconds: number, extra: Partial<SaleInput> = {}): SaleInput => ({
  id, createdAt: at(seconds), sellerId: "till1", sellerName: "Kouamé", paymentMethod: "especes", customerId: null, customerName: null,
  lines: [{ productId: "p0", productName: "Eau", unitId: "u0", unitName: "pièce", factor: 1, quantity: 4, unitPrice: 500 }], ...extra,
});
const cancel = (id: string, saleId: string, seconds: number, extra: Partial<SaleVoidInput> = {}): SaleVoidInput => ({ id, createdAt: at(seconds), saleId, reason: "Erreur de saisie", restock: true, sellerId: "owner", sellerName: "Awa", ...extra });
const withDiscount = (extra: Partial<SaleInput> = {}): Partial<SaleInput> => ({ discount: 200, discountReason: "Client fidèle", discountById: "owner", discountByName: "Awa", ...extra });

beforeEach(async () => {
  await clearAll();
  setDeviceRole(null);
  await commitOperations([
    op("settings.upsert", settings, at(0), "set"),
    op("seller.upsert", owner, at(0), "so"),
    op("seller.upsert", till, at(0), "st"),
    op("seller.upsert", gone, at(0), "sg"),
    op("customer.upsert", customer, at(0), "cu"),
    op("product.upsert", product, at(0), "pp"),
    op("stock.entry", entry, at(1), "ee"),
  ]);
});
afterEach(() => setDeviceRole(null));

describe("annuler une vente (dépôt)", () => {
  test("le gérant annule : la vente est marquée, le stock revient, tout reste cohérent avec le rejeu", async () => {
    await saveSale(sale("s1", 100));
    expect((await db.products.get("p0"))?.stockBase).toBe(46);
    await saveSaleVoid(cancel("v1", "s1", 200));
    const saved = await db.sales.get("s1");
    expect(saved?.voided).toMatchObject({ reason: "Erreur de saisie", byName: "Awa", restock: true });
    expect((await db.products.get("p0"))?.stockBase).toBe(50);
    await expectSameAsReplay();
    // la vente suivante repart d'un état exact
    await saveSale(sale("s2", 300));
    await expectSameAsReplay();
    expect((await db.products.get("p0"))?.stockBase).toBe(46);
  });

  test("un vendeur ne peut pas annuler, et rien n'est écrit", async () => {
    await saveSale(sale("s1", 100));
    const before = await db.operations.count();
    await expect(saveSaleVoid(cancel("v1", "s1", 200, { sellerId: "till1", sellerName: "Kouamé" }))).rejects.toThrow(/Seul le gérant/);
    expect(await db.operations.count()).toBe(before);
    expect((await db.sales.get("s1"))?.voided).toBeUndefined();
  });

  test("un gérant retiré ou un identifiant inconnu ne peuvent pas annuler", async () => {
    await saveSale(sale("s1", 100));
    await expect(saveSaleVoid(cancel("v1", "s1", 200, { sellerId: "gone", sellerName: "Ancien" }))).rejects.toThrow(/Seul le gérant/);
    await expect(saveSaleVoid(cancel("v2", "s1", 201, { sellerId: "nobody", sellerName: "?" }))).rejects.toThrow(/Seul le gérant/);
  });

  test("une caisse (appareil « till ») ne peut pas annuler, même avec le code du gérant", async () => {
    await saveSale(sale("s1", 100));
    setDeviceRole("till");
    expect(getDeviceRole()).toBe("till");
    await expect(saveSaleVoid(cancel("v1", "s1", 200))).rejects.toThrow(/caisse/);
    expect((await db.sales.get("s1"))?.voided).toBeUndefined();
  });

  test("motif obligatoire, vente inconnue, vente déjà annulée", async () => {
    await saveSale(sale("s1", 100));
    await expect(saveSaleVoid(cancel("v1", "s1", 200, { reason: "  " }))).rejects.toThrow(/motif/);
    await expect(saveSaleVoid(cancel("v2", "inconnue", 200))).rejects.toThrow(/introuvable/);
    await saveSaleVoid(cancel("v3", "s1", 201));
    await expect(saveSaleVoid(cancel("v4", "s1", 202))).rejects.toThrow(/déjà annulée/);
    expect((await db.products.get("p0"))?.stockBase).toBe(50);
  });

  test("rejouer la même annulation (renvoi après coupure) est sans effet", async () => {
    await saveSale(sale("s1", 100));
    const input = cancel("v1", "s1", 200);
    await saveSaleVoid(input);
    await saveSaleVoid(input);
    expect((await db.products.get("p0"))?.stockBase).toBe(50);
    expect(await db.operations.where("id").equals("v1").count()).toBe(1);
  });

  test("sans remise en stock, le stock ne change pas", async () => {
    await saveSale(sale("s1", 100));
    await saveSaleVoid(cancel("v1", "s1", 200, { restock: false }));
    expect((await db.products.get("p0"))?.stockBase).toBe(46);
    expect((await db.sales.get("s1"))?.voided?.restock).toBe(false);
    await expectSameAsReplay();
  });

  test("vente à crédit : le crédit baisse ; refusé si le client a déjà trop remboursé", async () => {
    const credit = (id: string, seconds: number, quantity: number): SaleInput => sale(id, seconds, { paymentMethod: "credit", customerId: "c1", customerName: "Awa", lines: [{ ...sale(id, seconds).lines[0], quantity }] });
    await saveSale(credit("c-a", 100, 2)); // 1 000
    await saveSale(credit("c-b", 110, 2)); // 1 000
    const repayment: Repayment = { id: "r1", createdAt: at(120), customerId: "c1", customerName: "Awa", amount: 1500, paymentMethod: "especes", sellerId: "owner", sellerName: "Awa" };
    await saveRepayment(repayment);
    // dû : 2 000 − 1 500 = 500. Annuler c-a (1 000) donnerait −500 : refusé.
    await expect(saveSaleVoid(cancel("v1", "c-a", 200))).rejects.toThrow(/déjà remboursé/);
    await saveRepayment({ ...repayment, id: "r2", createdAt: at(121), amount: 500 });
    // dû : 0. Annuler c-a donnerait −1 000 : refusé aussi.
    await expect(saveSaleVoid(cancel("v2", "c-a", 201))).rejects.toThrow(/déjà remboursé/);
  });

  test("vente à crédit sans remboursement : l'annulation passe", async () => {
    await saveSale(sale("c1", 100, { paymentMethod: "credit", customerId: "c1", customerName: "Awa" }));
    await saveSaleVoid(cancel("v1", "c1", 200));
    expect((await db.sales.get("c1"))?.voided).toBeDefined();
    await expectSameAsReplay();
  });
});

describe("remise sur ticket (dépôt)", () => {
  test("le gérant accorde une remise : total net, bénéfice net, lignes réparties", async () => {
    await saveSale(sale("s1", 100, withDiscount()));
    const saved = await db.sales.get("s1");
    expect(saved).toMatchObject({ grossTotal: 2000, total: 1800, discount: 200, discountByName: "Awa", profit: 600 });
    expect(saved?.lines[0].lineDiscount).toBe(200);
    await expectSameAsReplay();
  });

  test("un vendeur ne peut pas se donner une remise", async () => {
    await expect(saveSale(sale("s1", 100, withDiscount({ discountById: "till1", discountByName: "Kouamé" })))).rejects.toThrow(/Seul le gérant/);
    expect(await db.sales.get("s1")).toBeUndefined();
  });

  test("une remise sans motif, trop grande ou non entière est refusée", async () => {
    await expect(saveSale(sale("a", 100, withDiscount({ discountReason: "" })))).rejects.toThrow(/motif/);
    await expect(saveSale(sale("b", 101, withDiscount({ discount: 2000 })))).rejects.toThrow(/inférieure/);
    await expect(saveSale(sale("c", 102, withDiscount({ discount: 10.5 })))).rejects.toThrow(/entier/);
    expect(await db.sales.count()).toBe(0);
  });

  test("une caisse ne peut pas accorder de remise", async () => {
    setDeviceRole("till");
    await expect(saveSale(sale("s1", 100, withDiscount()))).rejects.toThrow(/caisse/);
    await saveSale(sale("s2", 101)); // une vente sans remise passe
    expect(await db.sales.get("s2")).toBeDefined();
  });

  test("remise puis annulation : le ticket annulé ne compte pour rien, le stock revient", async () => {
    await saveSale(sale("s1", 100, withDiscount()));
    await saveSaleVoid(cancel("v1", "s1", 200));
    expect((await db.products.get("p0"))?.stockBase).toBe(50);
    await expectSameAsReplay();
  });
});
