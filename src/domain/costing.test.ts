import { describe, expect, test } from "vitest";
import { lineCostFromAverage, lineProfit, receiveStock } from "./costing";
import { formatFcfa, lineRevenue } from "./money";
import { reduceAll } from "./reduce";
import type { ProductInput, SaleInput, StockEntryInput, SyncOperation } from "./types";

describe("CUMP et bénéfice", () => {
  test("le coût moyen pondéré suit les entrées et pas les ventes", () => {
    let stock = receiveStock(0, 0, 10, 10 * 200);
    expect(stock).toEqual({ stockBase: 10, avgCost: 200 });

    const soldCost = lineCostFromAverage(4, stock.avgCost);
    expect(soldCost).toBe(800);
    expect(lineProfit(lineRevenue(4, 400), soldCost)).toBe(800);
    stock = { stockBase: 6, avgCost: stock.avgCost };

    stock = receiveStock(stock.stockBase, stock.avgCost, 10, 10 * 260);
    expect(stock.stockBase).toBe(16);
    expect(stock.avgCost).toBe(237.5);

    const secondCost = lineCostFromAverage(2, stock.avgCost);
    expect(secondCost).toBe(475);
    expect(lineProfit(800, secondCost)).toBe(325);
  });

  test("un stock nul repart du coût de la nouvelle entrée", () => {
    const next = receiveStock(0, 999, 4, 4 * 150);
    expect(next.avgCost).toBe(150);
    expect(next.stockBase).toBe(4);
  });

  test("un stock négatif est comblé sans absorber l'ancien coût", () => {
    const next = receiveStock(-4, 100, 10, 10 * 200);
    expect(next.stockBase).toBe(6);
    expect(next.avgCost).toBe(200);
  });

  test("le rejeu fige le bénéfice de chaque vente au CUMP du moment", () => {
    const state = reduceAll([
      product(),
      purchase("e1", "2026-10-01T08:00:00.000Z", 10, 200),
      sale("s1", "2026-10-01T10:00:00.000Z", 4, 400),
      purchase("e2", "2026-10-02T08:00:00.000Z", 10, 260),
      sale("s2", "2026-10-02T11:00:00.000Z", 2, 400),
    ]);
    const first = state.sales.s1;
    const second = state.sales.s2;
    expect(first.cost).toBe(800);
    expect(first.profit).toBe(800);
    expect(first.total).toBe(1600);
    expect(second.cost).toBe(475);
    expect(second.profit).toBe(325);
    expect(state.products.riz.stockBase).toBe(14);
    expect(state.products.riz.avgCost).toBe(237.5);
  });

  test("les montants s'affichent en francs CFA avec un espace", () => {
    expect(formatFcfa(1500)).toBe("1\u00a0500\u00a0F CFA");
    expect(formatFcfa(0)).toBe("0\u00a0F CFA");
    expect(formatFcfa(-200)).toBe("-200\u00a0F CFA");
    expect(formatFcfa(12500)).toBe("12\u00a0500\u00a0F CFA");
  });
});

function product(): SyncOperation {
  const payload: ProductInput = {
    id: "riz",
    name: "Riz",
    category: "Épicerie",
    barcode: "",
    baseUnitName: "kg",
    lowStockThreshold: 2,
    units: [{ id: "kg", name: "kg", factor: 1, salePrice: 400 }],
    updatedAt: "2026-09-01T00:00:00.000Z",
    archived: false,
  };
  return { id: "op-p", type: "product.upsert", payload, createdAt: payload.updatedAt, deviceId: "test" };
}

function purchase(id: string, createdAt: string, quantity: number, cost: number): SyncOperation {
  const payload: StockEntryInput = {
    id,
    createdAt,
    businessDate: createdAt.slice(0, 10),
    productId: "riz",
    productName: "Riz",
    supplierName: "Adjamé",
    unitId: "kg",
    unitName: "kg",
    factor: 1,
    quantity,
    purchaseCost: cost,
    expiryDate: null,
    sellerId: "awa",
    sellerName: "Awa",
  };
  return { id: `op-${id}`, type: "stock.entry", payload, createdAt, deviceId: "test" };
}

function sale(id: string, createdAt: string, quantity: number, price: number): SyncOperation {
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
        productId: "riz",
        productName: "Riz",
        unitId: "kg",
        unitName: "kg",
        factor: 1,
        quantity,
        unitPrice: price,
      },
    ],
  };
  return { id: `op-${id}`, type: "sale.create", payload, createdAt, deviceId: "test" };
}
