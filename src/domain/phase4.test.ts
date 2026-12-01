import { describe, expect, test } from "vitest";
import { formatDateFr } from "./dates";
import { similarNames } from "./names";
import { popularity, soldBase, suggestThreshold } from "./rotation";
import { reduceAll } from "./reduce";
import { effectiveThreshold } from "./stock";
import { formatQty, formatQtyUnit, pluralUnit } from "./units";
import type { ProductInput, Sale, Settings, SyncOperation } from "./types";

const product = (id: string, category: string, threshold: number | null): ProductInput => ({
  id, name: id, category, barcode: "", baseUnitName: "pièce", lowStockThreshold: threshold,
  units: [{ id: `${id}u`, name: "pièce", factor: 1, salePrice: 100 }], updatedAt: "2026-10-01T00:00:00.000Z", archived: false,
});
const op = (type: SyncOperation["type"], payload: object, at = "2026-10-01T00:00:00.000Z"): SyncOperation => ({ id: `${type}-${(payload as { id: string }).id}-${at}`, type, payload, createdAt: at, deviceId: "d" });
const settings = (thresholds: Record<string, number>, at = "2026-10-01T00:00:00.000Z"): Settings => ({ id: "main", storeName: "Test", creditEnabled: false, expiryAlertDays: 7, categoryThresholds: thresholds, updatedAt: at });

describe("seuil d'alerte par catégorie", () => {
  test("ordre de priorité : produit, catégorie, général", () => {
    expect(effectiveThreshold(3, "Boissons", { Boissons: 12 })).toBe(3);
    expect(effectiveThreshold(null, "Boissons", { Boissons: 12 })).toBe(12);
    expect(effectiveThreshold(null, "Hygiène", { Boissons: 12 })).toBe(5);
    expect(effectiveThreshold(null, "Hygiène")).toBe(5);
    expect(effectiveThreshold(0, "Boissons", { Boissons: 12 })).toBe(0);
  });

  test("le seuil suit la catégorie, même si les réglages arrivent après le produit", () => {
    const state = reduceAll([
      op("product.upsert", product("eau", "Boissons", null)),
      op("product.upsert", product("jus", "Boissons", 2)),
      op("settings.upsert", settings({ Boissons: 20 }), "2026-10-02T00:00:00.000Z"),
    ]);
    expect(state.products.eau).toMatchObject({ lowStockThreshold: 20, thresholdOverride: null });
    expect(state.products.jus).toMatchObject({ lowStockThreshold: 2, thresholdOverride: 2 });
  });

  test("changer le défaut de la catégorie met à jour les produits qui le suivent", () => {
    const base = [op("product.upsert", product("eau", "Boissons", null))];
    const first = reduceAll([...base, op("settings.upsert", settings({ Boissons: 10 }))]);
    const second = reduceAll([...base, op("settings.upsert", settings({ Boissons: 10 })), op("settings.upsert", settings({ Boissons: 30 }), "2026-10-03T00:00:00.000Z")]);
    expect(first.products.eau.lowStockThreshold).toBe(10);
    expect(second.products.eau.lowStockThreshold).toBe(30);
  });
});

const sale = (id: string, at: string, productId: string, baseQuantity: number): Sale => ({
  id, createdAt: at, sellerId: "s", sellerName: "S", paymentMethod: "especes", customerId: null, customerName: null, total: 0, grossTotal: 0, cost: 0, profit: 0,
  lines: [{ productId, productName: productId, unitId: "u", unitName: "pièce", factor: 1, quantity: baseQuantity, unitPrice: 100, baseQuantity, lineTotal: 0, lineCost: 0 }],
});

describe("rotation des ventes", () => {
  const now = new Date("2026-11-30T12:00:00.000Z");
  const sales = [
    sale("a", "2026-11-25T10:00:00.000Z", "eau", 30),
    sale("b", "2026-11-10T10:00:00.000Z", "eau", 60),
    sale("c", "2026-09-01T10:00:00.000Z", "eau", 500),
    sale("d", "2026-11-20T10:00:00.000Z", "riz", 3),
  ];
  test("seules les ventes des 30 derniers jours comptent", () => {
    expect(soldBase(sales, "eau", now)).toBe(90);
  });
  test("suggestion : 7 jours de ventes au rythme moyen, arrondi au-dessus", () => {
    expect(suggestThreshold(sales, "eau", now)).toBe(21);
    expect(suggestThreshold(sales, "riz", now)).toBe(1);
    expect(suggestThreshold(sales, "inconnu", now)).toBeNull();
  });
  test("popularité : nombre de lignes de vente récentes", () => {
    const ranking = popularity([...sales, sale("e", "2026-11-26T10:00:00.000Z", "riz", 1)], now);
    expect(ranking.get("eau")).toBe(2);
    expect(ranking.get("riz")).toBe(2);
    expect(ranking.has("autre")).toBe(false);
  });
});

describe("noms proches", () => {
  const existing = [{ id: "1", name: "Eau minérale Awa 1,5 L" }, { id: "2", name: "Sel iodé" }, { id: "3", name: "Sucre" }];
  test("identique ou à une faute près", () => {
    expect(similarNames("eau minerale awa 1,5 l", existing)).toEqual(["Eau minérale Awa 1,5 L"]);
    expect(similarNames("Eau minerale Awa 1.5 L", existing)).toEqual(["Eau minérale Awa 1,5 L"]);
    expect(similarNames("Sucree", existing)).toEqual(["Sucre"]);
  });
  test("pas de faux positif sur des noms courts ou différents", () => {
    expect(similarNames("Sel", existing)).toEqual([]);
    expect(similarNames("Riz parfumé", existing)).toEqual([]);
    expect(similarNames("Su", existing)).toEqual([]);
  });
  test("on s'exclut soi-même quand on modifie", () => {
    expect(similarNames("Sucre", existing, "3")).toEqual([]);
  });
});

describe("pluriels, quantités et dates", () => {
  test.each([
    [22, "pièce", "22 pièces"],
    [1, "pièce", "1 pièce"],
    [1.5, "sachet", "1,5 sachet"],
    [2, "sachet", "2 sachets"],
    [0, "boîte", "0 boîte"],
    [3, "kg", "3 kg"],
    [48, "bouteille", "48 bouteilles"],
    [2, "paquet de 6", "2 paquets de 6"],
    [2, "sac de 25 kg", "2 sacs de 25 kg"],
    [2, "pot", "2 pots"],
    [5, "bidon 5 L", "5 bidons 5 L"],
    [2, "bureau", "2 bureaux"],
    [2, "bocal", "2 bocaux"],
    [2, "pain", "2 pains"],
    [2, "lots", "2 lots"],
  ])("%s %s → %s", (quantity, unit, expected) => expect(formatQtyUnit(quantity, unit)).toBe(expected));

  test("pluralUnit ne touche pas à un nom vide", () => {
    expect(pluralUnit("  ", 5)).toBe("");
  });

  test("séparateur de milliers identique pour les quantités et les montants", () => {
    expect(formatQty(12500)).toBe("12 500");
    expect(formatQty(2.5)).toBe("2,5");
  });

  test("date jj/mm/aaaa", () => {
    expect(formatDateFr("2026-10-01")).toBe("01/10/2026");
    expect(formatDateFr("n'importe quoi")).toBe("n'importe quoi");
  });
});

describe("import : noms proches", () => {
  test("un nom à une faute d'un produit existant est signalé sans être bloqué", async () => {
    const { planImport } = await import("./importProducts");
    const plan = planImport(
      [["Nom", "Prix de vente"], ["Sucre en poudree", "1300"], ["Riz", "700"]],
      [{ name: "Sucre en poudre", barcode: "", archived: false }],
    );
    expect(plan.rows[0].status).toBe("ok");
    expect(plan.rows[0].warnings.join(" ")).toMatch(/Nom proche de « Sucre en poudre »/);
    expect(plan.rows[1].warnings.join(" ")).not.toMatch(/proche/);
  });
});
