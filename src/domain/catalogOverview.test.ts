import { describe, expect, test } from "vitest";
import { catalogOverview, inventoryOverview } from "./inventory";
import type { Product, Sale } from "./types";

const NOW = new Date("2026-12-01T12:00:00.000Z");

function product(id: string, patch: Partial<Product> = {}): Product {
  return {
    id,
    name: id,
    category: "Boissons",
    barcode: "",
    baseUnitName: "pièce",
    lowStockThreshold: 5,
    thresholdOverride: null,
    units: [{ id: `${id}-u`, name: "pièce", factor: 1, salePrice: 500 }],
    archived: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
    stockBase: 10,
    avgCost: 300,
    ...patch,
  } as Product;
}

function sale(id: string, createdAt: string, productId: string, baseQuantity: number): Sale {
  return { id, createdAt, lines: [{ productId, productName: productId, baseQuantity }] } as unknown as Sale;
}

describe("catalogOverview", () => {
  test("compte, valeur, ruptures, stock bas, prix sous le coût", () => {
    const overview = catalogOverview(
      [product("a"), product("b", { stockBase: 0 }), product("c", { stockBase: 3 }), product("d", { avgCost: 800 }), product("x", { archived: true })],
      [],
      NOW,
    );
    expect(overview.count).toBe(4);
    expect(overview.value).toBe((10 + 3 + 10) * 300 - 10 * 300 + 10 * 800);
    expect(overview.out.map((item) => item.id)).toEqual(["b"]);
    expect(overview.low.map((item) => item.id)).toEqual(["c"]);
    expect(overview.belowCost.map((item) => item.id)).toEqual(["d"]);
    expect(overview.categories).toEqual([{ name: "Boissons", count: 4 }]);
  });

  test("plus vendus sur 7 jours et produits dormants", () => {
    const overview = catalogOverview(
      [product("a"), product("b"), product("c")],
      [
        sale("s1", "2026-11-30T10:00:00.000Z", "a", 4),
        sale("s2", "2026-11-29T10:00:00.000Z", "b", 9),
        sale("s3", "2026-11-01T10:00:00.000Z", "c", 50),
      ],
      NOW,
    );
    expect(overview.topWeek.map((item) => item.productId)).toEqual(["b", "a"]);
    expect(overview.soldWeek.get("c")).toBeUndefined();
    expect(overview.idle.map((item) => item.id)).toEqual(["c"]);
  });

  test("un produit en stock jamais vendu depuis 30 jours est dormant", () => {
    const overview = catalogOverview([product("a"), product("b", { stockBase: 0 })], [sale("s", "2026-09-01T10:00:00.000Z", "a", 1)], NOW);
    expect(overview.idle.map((item) => item.id)).toEqual(["a"]);
  });
});

describe("inventoryOverview", () => {
  test("coût total, valeur de vente et coût par catégorie", () => {
    const overview = inventoryOverview([
      product("a"),
      product("c", { stockBase: 3, category: "Épicerie" }),
      product("n", { avgCost: 0 }),
      product("z", { stockBase: 0 }),
    ]);
    expect(overview.value).toBe(10 * 300 + 3 * 300);
    expect(overview.retailValue).toBe(23 * 500);
    expect(overview.retailKnownCost).toBe(13 * 500);
    expect(overview.byCategory).toEqual([{ name: "Boissons", value: 3000 }, { name: "Épicerie", value: 900 }]);
    expect(overview.unknownCost.map((item) => item.id)).toEqual(["n"]);
  });
});
