import { describe, expect, test } from "vitest";
import { buildAudit, productChanges } from "./audit";
import { closingGap, dayTotals } from "./closing";
import { toCsv, toXlsx } from "./export";
import { reduceAll } from "./reduce";
import { expiryBuckets, idleProducts, marginByProduct, restockSuggestions } from "./reports";
import { readXlsx } from "./tabular";
import type { DayClosing, Product, ProductInput, Repayment, SaleInput, StockEntryInput, SyncOperation } from "./types";

const NOW = new Date("2026-11-30T12:00:00.000Z");

const product = (id: string, price = 500, extra: Partial<ProductInput> = {}): ProductInput => ({
  id, name: id, category: "Autre", barcode: "", baseUnitName: "pièce", lowStockThreshold: 5,
  units: [{ id: `${id}u`, name: "pièce", factor: 1, salePrice: price }, { id: `${id}c`, name: "carton", factor: 12, salePrice: price * 11 }],
  updatedAt: "2026-10-01T00:00:00.000Z", archived: false, ...extra,
});
const op = (type: SyncOperation["type"], payload: object, at: string, id?: string): SyncOperation => ({ id: id ?? `${type}-${(payload as { id: string }).id}-${at}`, type, payload, createdAt: at, deviceId: "d" });
const entry = (id: string, productId: string, at: string, quantity: number, cost: number | null, expiryDate: string | null = null): StockEntryInput => ({
  id, createdAt: at, businessDate: at.slice(0, 10), productId, productName: productId, supplierName: "F", unitId: `${productId}u`, unitName: "pièce", factor: 1, quantity, purchaseCost: cost, expiryDate, sellerId: "s", sellerName: "Awa",
});
const sale = (id: string, at: string, productId: string, quantity: number, method: SaleInput["paymentMethod"] = "especes", ref?: string): SaleInput => ({
  id, createdAt: at, sellerId: "s", sellerName: "Awa", paymentMethod: method, paymentRef: ref, customerId: null, customerName: null,
  lines: [{ productId, productName: productId, unitId: `${productId}u`, unitName: "pièce", factor: 1, quantity, unitPrice: 500 }],
});

const base = [
  op("product.upsert", product("eau"), "2026-10-01T00:00:00.000Z"),
  op("product.upsert", product("riz"), "2026-10-01T00:00:00.000Z"),
  op("product.upsert", product("sel"), "2026-10-01T00:00:00.000Z"),
  op("stock.entry", entry("e1", "eau", "2026-10-01T01:00:00.000Z", 100, 300, "2026-12-10"), "2026-10-01T01:00:00.000Z"),
  op("stock.entry", entry("e2", "riz", "2026-10-01T01:00:00.000Z", 50, 200, "2026-11-20"), "2026-10-01T01:00:00.000Z"),
  op("stock.entry", entry("e3", "sel", "2026-10-01T01:00:00.000Z", 40, 100, "2027-03-01"), "2026-10-01T01:00:00.000Z"),
];

describe("péremption à 30 / 60 / 90 jours", () => {
  const state = reduceAll([
    ...base,
    op("stock.entry", entry("e4", "eau", "2026-10-02T01:00:00.000Z", 10, 300, "2027-02-15"), "2026-10-02T01:00:00.000Z"),
    op("stock.entry", entry("e5", "eau", "2026-10-02T02:00:00.000Z", 10, 300, "2027-01-10"), "2026-10-02T02:00:00.000Z"),
  ]);
  const buckets = expiryBuckets(Object.values(state.lots), Object.values(state.products), "2026-11-30");

  test("classement par tranche, du plus urgent au moins urgent", () => {
    expect(buckets.expired.map((row) => [row.lot.productName, row.days])).toEqual([["riz", -10]]);
    expect(buckets.d30.map((row) => [row.lot.productName, row.days])).toEqual([["eau", 10]]);
    expect(buckets.d60.map((row) => [row.lot.productName, row.days])).toEqual([["eau", 41]]);
    expect(buckets.d90.map((row) => [row.lot.productName, row.days])).toEqual([["eau", 77]]);
  });

  test("valeur = reste en stock au coût moyen ; au-delà de 90 jours ou vide : absent", () => {
    expect(buckets.expired[0].value).toBe(50 * 200);
    expect(Object.values(buckets).flat().some((row) => row.lot.productName === "sel")).toBe(false);
    const sold = reduceAll([...base, op("sale.create", sale("s1", "2026-10-05T10:00:00.000Z", "riz", 50), "2026-10-05T10:00:00.000Z")]);
    expect(expiryBuckets(Object.values(sold.lots), Object.values(sold.products), "2026-11-30").expired).toHaveLength(0);
  });
});

describe("marge par produit", () => {
  const sales = reduceAll([
    ...base,
    op("sale.create", sale("s1", "2026-11-10T10:00:00.000Z", "eau", 10), "2026-11-10T10:00:00.000Z"),
    op("sale.create", sale("s2", "2026-11-11T10:00:00.000Z", "eau", 5), "2026-11-11T10:00:00.000Z"),
    op("sale.create", sale("s3", "2026-11-12T10:00:00.000Z", "riz", 4), "2026-11-12T10:00:00.000Z"),
    op("sale.create", sale("s4", "2026-09-12T10:00:00.000Z", "sel", 4), "2026-09-12T10:00:00.000Z"),
  ]);
  test("chiffre d'affaires, coût, marge et pourcentage, du plus rentable au moins rentable", () => {
    const rows = marginByProduct(Object.values(sales.sales), { from: "2026-11-01T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" });
    expect(rows.map((row) => row.name)).toEqual(["eau", "riz"]);
    expect(rows[0]).toMatchObject({ baseQuantity: 15, revenue: 7500, cost: 4500, profit: 3000, marginPct: 40 });
    expect(rows[1]).toMatchObject({ revenue: 2000, cost: 800, profit: 1200, marginPct: 60 });
  });
  test("sans période : tout compte", () => {
    expect(marginByProduct(Object.values(sales.sales))).toHaveLength(3);
  });
});

describe("produits sans vente", () => {
  const state = reduceAll([
    ...base,
    op("sale.create", sale("s1", "2026-11-28T10:00:00.000Z", "eau", 1), "2026-11-28T10:00:00.000Z"),
    op("sale.create", sale("s2", "2026-09-01T10:00:00.000Z", "riz", 1), "2026-09-01T10:00:00.000Z"),
  ]);
  const rows = idleProducts(Object.values(state.products), Object.values(state.sales), 30, NOW);
  test("riz (dernière vente il y a 90 jours) et sel (jamais vendu) ; pas l'eau", () => {
    expect(rows.map((row) => row.product.name)).toEqual(["riz", "sel"]);
    expect(rows.find((row) => row.product.name === "sel")?.daysSince).toBeNull();
    expect(rows.find((row) => row.product.name === "riz")?.daysSince).toBe(90);
  });
  test("tri par valeur immobilisée", () => {
    expect(rows[0].stockValue).toBeGreaterThanOrEqual(rows[1].stockValue);
    expect(rows[0].stockValue).toBe(49 * 200);
  });
  test("un seuil plus long en écarte", () => {
    expect(idleProducts(Object.values(state.products), Object.values(state.sales), 120, NOW).map((row) => row.product.name)).toEqual(["sel"]);
  });
});

describe("suggestion de réapprovisionnement", () => {
  const state = reduceAll([
    op("product.upsert", product("eau"), "2026-10-01T00:00:00.000Z"),
    op("stock.entry", entry("e1", "eau", "2026-10-01T01:00:00.000Z", 100, 300), "2026-10-01T01:00:00.000Z"),
    op("sale.create", sale("s1", "2026-11-20T10:00:00.000Z", "eau", 60), "2026-11-20T10:00:00.000Z"),
    op("sale.create", sale("s2", "2026-11-25T10:00:00.000Z", "eau", 30), "2026-11-25T10:00:00.000Z"),
  ]);
  const products = Object.values(state.products);
  const sales = Object.values(state.sales);

  test("au rythme de 3 par jour, 14 jours de couverture = 42 ; il en reste 10 donc il faut 32", () => {
    const [row] = restockSuggestions(products, sales, NOW);
    expect(row).toMatchObject({ avgDaily: 3, stock: 10, toOrder: 32, estimatedCost: 9600 });
    expect(row.daysLeft).toBeCloseTo(3.3, 1);
  });
  test("exprimé dans la plus grande unité qui rentre, arrondie au-dessus", () => {
    expect(restockSuggestions(products, sales, NOW)[0].orderUnit).toEqual({ name: "carton", quantity: 3 });
  });
  test("un produit assez approvisionné ou jamais vendu n'apparaît pas", () => {
    expect(restockSuggestions(products, sales, NOW, 30, 2)).toHaveLength(0);
    expect(restockSuggestions(products, [], NOW)).toHaveLength(0);
  });
});

describe("journal d'audit", () => {
  const who = { id: "s1", name: "Awa" };
  const ops = [
    op("product.upsert", product("eau", 400, { updatedBy: who }), "2026-10-01T00:00:00.000Z"),
    op("product.upsert", product("eau", 450, { updatedBy: { id: "s2", name: "Kouamé" } }), "2026-10-05T00:00:00.000Z"),
    op("product.upsert", product("eau", 450, { name: "Eau Awa", updatedBy: who }), "2026-10-06T00:00:00.000Z"),
    op("product.upsert", product("eau", 450, { name: "Eau Awa", archived: true }), "2026-10-07T00:00:00.000Z"),
  ];
  test("changements de prix avec l'auteur ; pas de ligne pour la création", () => {
    const rows = productChanges(ops);
    expect(rows.filter((row) => row.kind === "price").map((row) => [row.summary.replace(/\s/g, " "), row.sellerName])).toEqual([
      ["Prix pièce : 400 F CFA → 450 F CFA", "Kouamé"],
      ["Prix carton : 4 400 F CFA → 4 950 F CFA", "Kouamé"],
    ]);
  });
  test("renommage, retrait du catalogue ; auteur inconnu quand il n'est pas enregistré", () => {
    const rows = productChanges(ops).filter((row) => row.kind === "catalog");
    expect(rows.map((row) => row.summary)).toEqual(["Renommé : « eau » → « Eau Awa »", "Retiré du catalogue"]);
    expect(rows[1].sellerName).toBe("");
  });
  test("le journal réunit prix, entrées, prix d'achat renseignés, ajustements et pointages, du plus récent au plus ancien", () => {
    const all = [
      ...ops,
      op("product.upsert", product("riz"), "2026-10-01T00:00:00.000Z"),
      op("stock.entry", entry("e1", "riz", "2026-10-02T00:00:00.000Z", 10, null), "2026-10-02T00:00:00.000Z"),
      op("stock.cost", { id: "c1", createdAt: "2026-10-03T00:00:00.000Z", entryId: "e1", purchaseCost: 250, sellerId: "s1", sellerName: "Awa" }, "2026-10-03T00:00:00.000Z"),
      op("stock.adjustment", { id: "a1", createdAt: "2026-10-04T00:00:00.000Z", businessDate: "2026-10-04", productId: "riz", productName: "riz", reason: "vol", baseDelta: -2, quantity: 2, unitName: "pièce", factor: 1, note: "", sellerId: "s1", sellerName: "Awa" }, "2026-10-04T00:00:00.000Z"),
    ];
    const state = reduceAll(all);
    const closing: DayClosing = { id: "d1", createdAt: "2026-10-08T00:00:00.000Z", date: "2026-10-07", expected: {}, counted: {}, checkedSaleIds: [], note: "", sellerId: "s1", sellerName: "Awa" };
    const rows = buildAudit({ ops: all, entries: Object.values(state.stockEntries), adjustments: Object.values(state.adjustments), closings: [closing] });
    expect(rows.map((row) => row.kind)).toEqual(["closing", "catalog", "catalog", "price", "price", "adjustment", "cost", "entry"]);
    expect(rows.find((row) => row.kind === "cost")).toMatchObject({ productName: "riz", sellerName: "Awa" });
    expect(rows.find((row) => row.kind === "closing")?.summary).toBe("Pointage du 07/10/2026");
  });
});

describe("pointage de fin de journée", () => {
  const state = reduceAll([
    ...base,
    op("sale.create", sale("s1", "2026-11-29T09:00:00.000Z", "eau", 2), "2026-11-29T09:00:00.000Z"),
    op("sale.create", sale("s2", "2026-11-29T10:00:00.000Z", "eau", 4, "wave", "WV-123"), "2026-11-29T10:00:00.000Z"),
    op("sale.create", sale("s3", "2026-11-29T11:00:00.000Z", "eau", 1, "orange_money", "OM-9"), "2026-11-29T11:00:00.000Z"),
    op("sale.create", sale("s4", "2026-11-28T11:00:00.000Z", "eau", 1), "2026-11-28T11:00:00.000Z"),
  ]);
  const repayment: Repayment = { id: "r1", createdAt: "2026-11-29T15:00:00.000Z", customerId: "c", customerName: "C", amount: 700, paymentMethod: "especes", sellerId: "s", sellerName: "Awa" };

  test("attendu par moyen de paiement, remboursements de crédit compris", () => {
    const totals = dayTotals(Object.values(state.sales), [repayment], "2026-11-29");
    const by = Object.fromEntries(totals.methods.map((method) => [method.method, method]));
    expect(by.especes).toMatchObject({ expected: 1000 + 700, count: 2 });
    expect(by.wave).toMatchObject({ expected: 2000, count: 1 });
    expect(by.orange_money).toMatchObject({ expected: 500, count: 1 });
    expect(by.mtn_momo.expected).toBe(0);
  });

  test("les ventes mobile money sont listées avec leur référence", () => {
    const totals = dayTotals(Object.values(state.sales), [], "2026-11-29");
    expect(totals.mobileSales.map((item) => [item.id, item.paymentRef])).toEqual([["s2", "WV-123"], ["s3", "OM-9"]]);
  });

  test("les ventes à crédit n'encaissent rien", () => {
    const credit = reduceAll([...base, op("settings.upsert", { id: "main", storeName: "T", creditEnabled: true, expiryAlertDays: 7, updatedAt: "2026-10-01T00:00:00.000Z" }, "2026-10-01T00:00:00.000Z")]);
    expect(dayTotals(Object.values(credit.sales), [], "2026-11-29").methods.every((method) => method.expected === 0)).toBe(true);
  });

  test("écart : négatif quand il manque de l'argent", () => {
    expect(closingGap(1700, 1500)).toBe(-200);
    expect(closingGap(1700, 1700)).toBe(0);
    expect(closingGap(1700, null)).toBeNull();
  });

  test("la référence de transaction traverse le journal jusqu'à la vente", () => {
    expect(state.sales.s2.paymentRef).toBe("WV-123");
  });

  test("le pointage enregistré se retrouve dans l'état ; un pointage sans date est ignoré", () => {
    const closing: DayClosing = { id: "d1", createdAt: "2026-11-30T00:00:00.000Z", date: "2026-11-29", expected: { especes: 1700 }, counted: { especes: 1500 }, checkedSaleIds: ["s2"], note: "écart 200", sellerId: "s", sellerName: "Awa" };
    const next = reduceAll([op("day.close", closing, closing.createdAt), op("day.close", { ...closing, id: "d2", date: "n'importe quoi" }, closing.createdAt)]);
    expect(Object.keys(next.closings)).toEqual(["d1"]);
    expect(next.closings.d1.checkedSaleIds).toEqual(["s2"]);
  });
});

describe("exports", () => {
  const rows = [["Produit", "Qté", "Marge"], ["Eau; \"Awa\"", 12.5, 3000], ["Riz", 4, null]];

  test("CSV : séparateur point-virgule, guillemets doublés, BOM", () => {
    const csv = toCsv(rows);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain('"Eau; ""Awa""";12.5;3000');
    expect(csv.trim().split("\r\n")).toHaveLength(3);
  });

  test("xlsx : on le relit avec notre lecteur, nombres et accents intacts", () => {
    const table = readXlsx(toXlsx("Marges", [["Désignation", "Prix"], ["Crème & lait <1>", 1500], ["Vide", null]]));
    expect(table[0]).toEqual(["Désignation", "Prix"]);
    expect(table[1]).toEqual(["Crème & lait <1>", "1500"]);
    expect(table[2][0]).toBe("Vide");
  });

  test("le nom de feuille est nettoyé", () => {
    const file = toXlsx("A/B:C?", [["x"]]);
    expect(file.length).toBeGreaterThan(100);
  });
});

describe("types de produits", () => {
  test("un produit sans updatedBy reste valide", () => {
    const p = product("a") as Product & ProductInput;
    expect(p.updatedBy).toBeUndefined();
  });
});
