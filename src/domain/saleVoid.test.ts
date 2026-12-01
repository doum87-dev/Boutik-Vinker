import { describe, expect, test } from "vitest";
import { buildAudit, saleControls } from "./audit";
import { dayTotals } from "./closing";
import { summarize } from "./dashboard";
import { buildMovements } from "./inventory";
import { popularity } from "./rotation";
import { allocateDiscount, customerBalance, reduceAll } from "./reduce";
import { validateSale, validateSaleVoid } from "./validate";
import type { Customer, ProductInput, SaleInput, SaleVoidInput, StockEntryInput, SyncOperation } from "./types";

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 30, 8, minutes, 0)).toISOString();
let counter = 0;
const op = (type: SyncOperation["type"], payload: unknown, createdAt: string, id = `op${counter++}`): SyncOperation => ({ id, type, payload, createdAt, deviceId: "d1" });

const water: ProductInput = { id: "eau", name: "Eau", category: "Boissons", barcode: "", baseUnitName: "bouteille", lowStockThreshold: 5, units: [{ id: "b", name: "bouteille", factor: 1, salePrice: 400 }, { id: "p6", name: "paquet de 6", factor: 6, salePrice: 2200 }], updatedAt: at(0), archived: false };
const rice: ProductInput = { id: "riz", name: "Riz", category: "Epicerie", barcode: "", baseUnitName: "kg", lowStockThreshold: 5, units: [{ id: "kg", name: "kg", factor: 1, salePrice: 700 }], updatedAt: at(0), archived: false };
const customer: Customer = { id: "c1", name: "Awa", phone: "", note: "", updatedAt: at(0), archived: false };
const entry = (id: string, productId: string, quantity: number, cost: number, minutes = 1): StockEntryInput => ({ id, createdAt: at(minutes), businessDate: "2026-11-30", productId, productName: productId, supplierName: "F", unitId: "x", unitName: "u", factor: 1, quantity, purchaseCost: cost, expiryDate: null, sellerId: "s", sellerName: "S" });
const sale = (id: string, minutes: number, extra: Partial<SaleInput> = {}): SaleInput => ({
  id, createdAt: at(minutes), sellerId: "s1", sellerName: "Kouamé", paymentMethod: "especes", customerId: null, customerName: null,
  lines: [{ productId: "eau", productName: "Eau", unitId: "b", unitName: "bouteille", factor: 1, quantity: 3, unitPrice: 400 }, { productId: "riz", productName: "Riz", unitId: "kg", unitName: "kg", factor: 1, quantity: 2, unitPrice: 700 }],
  ...extra,
});
const voidOf = (id: string, saleId: string, minutes: number, restock = true): SaleVoidInput => ({ id, createdAt: at(minutes), saleId, reason: "Erreur de saisie", restock, sellerId: "owner", sellerName: "Awa" });

const base = () => [
  op("customer.upsert", customer, at(0)),
  op("product.upsert", water, at(0)),
  op("product.upsert", rice, at(0)),
  op("stock.entry", entry("e1", "eau", 50, 250), at(1)),
  op("stock.entry", entry("e2", "riz", 30, 500), at(1)),
];

describe("remise sur ticket", () => {
  test("le montant est réparti sur les lignes et le total est net", () => {
    const state = reduceAll([...base(), op("sale.create", sale("s1", 10, { discount: 200, discountReason: "Fidèle", discountById: "owner", discountByName: "Awa" }), at(10))]);
    const result = state.sales.s1;
    expect(result.grossTotal).toBe(2600);
    expect(result.total).toBe(2400);
    expect(result.discount).toBe(200);
    expect(result.lines.map((line) => line.lineDiscount)).toEqual([92, 108]);
    expect(result.lines.reduce((sum, line) => sum + line.lineTotal, 0)).toBe(2400);
    // coût : 3×250 + 2×500 = 1750 ; bénéfice net de la remise
    expect(result.cost).toBe(1750);
    expect(result.profit).toBe(650);
  });

  test("une remise invalide dans le journal est ignorée, pas crue", () => {
    for (const discount of [-5, 0, 10.5, 99999]) {
      const state = reduceAll([...base(), op("sale.create", sale("s1", 10, { discount }), at(10))]);
      expect(state.sales.s1.total).toBe(2600);
      expect(state.sales.s1.discount).toBeUndefined();
    }
  });

  test("la répartition retombe toujours sur le montant exact", () => {
    for (const discount of [1, 7, 333, 999]) {
      const parts = allocateDiscount([100, 333, 567], discount);
      expect(parts.reduce((sum, part) => sum + part, 0)).toBe(discount);
      expect(parts.every((part) => part >= 0)).toBe(true);
    }
  });

  test("validation : entier, inférieur au ticket, motif et gérant obligatoires", () => {
    const ok = sale("s", 1, { discount: 100, discountReason: "Fidèle", discountById: "owner", discountByName: "Awa" });
    expect(validateSale(ok, false)).toBeNull();
    expect(validateSale({ ...ok, discount: 0 }, false)).toMatch(/entier/);
    expect(validateSale({ ...ok, discount: 12.5 }, false)).toMatch(/entier/);
    expect(validateSale({ ...ok, discount: 2600 }, false)).toMatch(/inférieure/);
    expect(validateSale({ ...ok, discountReason: " " }, false)).toMatch(/motif/);
    expect(validateSale({ ...ok, discountById: undefined }, false)).toMatch(/gérant/);
    expect(validateSale(sale("s", 1), false)).toBeNull();
  });
});

describe("annulation de vente", () => {
  test("la vente est marquée annulée, le stock revient, le coût moyen ne bouge pas", () => {
    const before = reduceAll([...base(), op("sale.create", sale("s1", 10), at(10))]);
    expect(before.products.eau.stockBase).toBe(47);
    const state = reduceAll([...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1")]);
    expect(state.sales.s1.voided).toMatchObject({ id: "v1", reason: "Erreur de saisie", restock: true, byName: "Awa" });
    expect(state.products.eau.stockBase).toBe(50);
    expect(state.products.riz.stockBase).toBe(30);
    expect(state.products.eau.avgCost).toBe(250);
    expect(Object.values(state.lots).filter((lot) => lot.supplierName === "Retour de vente")).toHaveLength(2);
  });

  test("sans remise en stock, le stock reste comme après la vente", () => {
    const state = reduceAll([...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.void", voidOf("v1", "s1", 20, false), at(20), "v1")]);
    expect(state.sales.s1.voided?.restock).toBe(false);
    expect(state.products.eau.stockBase).toBe(47);
  });

  test("une annulation datée avant la vente (horloges décalées) agit quand même", () => {
    const normal = reduceAll([...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1")]);
    const skewed = reduceAll([...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.void", voidOf("v1", "s1", 5), at(5), "v1")]);
    expect(skewed.sales.s1.voided?.id).toBe("v1");
    expect(skewed.products.eau.stockBase).toBe(normal.products.eau.stockBase);
    expect(skewed.products.riz.stockBase).toBe(normal.products.riz.stockBase);
  });

  test("deux annulations de la même vente : la première compte, une seule remise en stock", () => {
    const state = reduceAll([...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1"), op("sale.void", voidOf("v2", "s1", 21), at(21), "v2")]);
    expect(state.sales.s1.voided?.id).toBe("v1");
    expect(state.products.eau.stockBase).toBe(50);
  });

  test("annuler une vente inconnue ne casse rien", () => {
    const state = reduceAll([...base(), op("sale.void", voidOf("v1", "fantome", 20), at(20), "v1")]);
    expect(state.products.eau.stockBase).toBe(50);
    expect(Object.keys(state.sales)).toHaveLength(0);
  });

  test("le tableau de bord ne compte plus la vente mais la signale", () => {
    const ops = [...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.create", sale("s2", 11), at(11)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1")];
    const state = reduceAll(ops);
    const summary = summarize({ sales: Object.values(state.sales), products: Object.values(state.products), lots: Object.values(state.lots), sellers: [], period: "today", now: new Date(at(30)), expiryAlertDays: 7 });
    expect(summary.saleCount).toBe(1);
    expect(summary.revenue).toBe(2600);
    expect(summary.voidedCount).toBe(1);
    expect(summary.voidedTotal).toBe(2600);
    expect(summary.payments[0].total).toBe(2600);
    expect(summary.bestSellers.reduce((sum, item) => sum + item.baseQuantity, 0)).toBe(5);
  });

  test("le pointage n'attend plus l'argent d'une vente annulée", () => {
    const state = reduceAll([...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.create", sale("s2", 11), at(11)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1")]);
    const totals = dayTotals(Object.values(state.sales), [], "2026-11-30");
    expect(totals.methods.find((method) => method.method === "especes")).toMatchObject({ expected: 2600, count: 1 });
  });

  test("le crédit du client baisse quand une vente à crédit est annulée", () => {
    const credit = sale("s1", 10, { paymentMethod: "credit", customerId: "c1", customerName: "Awa" });
    const open = reduceAll([...base(), op("sale.create", credit, at(10))]);
    expect(customerBalance(open, "c1")).toBe(2600);
    const closed = reduceAll([...base(), op("sale.create", credit, at(10)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1")]);
    expect(customerBalance(closed, "c1")).toBe(0);
  });

  test("la rotation des ventes ignore la vente annulée", () => {
    const state = reduceAll([...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1")]);
    expect(popularity(Object.values(state.sales), new Date(at(30))).size).toBe(0);
  });

  test("les mouvements de stock montrent la vente puis la remise en stock", () => {
    const state = reduceAll([...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1")]);
    const movements = buildMovements({ entries: Object.values(state.stockEntries), adjustments: [], sales: Object.values(state.sales) });
    const water = movements.filter((item) => item.productId === "eau" && item.kind !== "entry");
    expect(water.map((item) => [item.label, item.baseDelta])).toEqual([["Annulation de vente", 3], ["Vente", -3]]);
    expect(water.reduce((sum, item) => sum + item.baseDelta, 0)).toBe(0);
  });

  test("le journal d'audit garde l'annulation et la remise : qui, quand, pourquoi", () => {
    const discounted = sale("s1", 10, { discount: 200, discountReason: "Fidèle", discountById: "owner", discountByName: "Awa" });
    const state = reduceAll([...base(), op("sale.create", discounted, at(10)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1")]);
    const rows = saleControls(Object.values(state.sales));
    expect(rows.map((row) => row.kind).sort()).toEqual(["discount", "void"]);
    const voidRow = rows.find((row) => row.kind === "void");
    expect(voidRow?.sellerName).toBe("Awa");
    expect(voidRow?.summary).toMatch(/Erreur de saisie/);
    expect(voidRow?.summary).toMatch(/remis en stock/);
    expect(rows.find((row) => row.kind === "discount")?.summary).toMatch(/Fidèle/);
    expect(buildAudit({ ops: [], entries: [], adjustments: [], closings: [], sales: Object.values(state.sales) })).toHaveLength(2);
  });

  test("validation du motif et de l'auteur", () => {
    expect(validateSaleVoid(voidOf("v", "s", 1))).toBeNull();
    expect(validateSaleVoid({ ...voidOf("v", "s", 1), reason: "  " })).toMatch(/motif/);
    expect(validateSaleVoid({ ...voidOf("v", "s", 1), reason: "ab" })).toMatch(/motif/);
    expect(validateSaleVoid({ ...voidOf("v", "s", 1), sellerId: "" })).toMatch(/gérant/);
    expect(validateSaleVoid({ ...voidOf("v", "", 1) })).toMatch(/introuvable/);
  });

  test("rejouer le même journal donne toujours le même résultat", () => {
    const ops = [...base(), op("sale.create", sale("s1", 10), at(10)), op("sale.void", voidOf("v1", "s1", 20), at(20), "v1"), op("sale.create", sale("s2", 25), at(25))];
    expect(JSON.stringify(reduceAll(ops))).toBe(JSON.stringify(reduceAll([...ops].reverse())));
  });
});
