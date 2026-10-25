import { describe, expect, test } from "vitest";
import { buildDemoOperations } from "./demo";
import { customerBalance, reduceAll } from "./reduce";
import { assertEnoughStock, isLowStock, StockError } from "./stock";
import { toBaseQuantity } from "./units";
import type { Customer, ProductInput, Repayment, SaleInput, StockEntryInput, SyncOperation } from "./types";

describe("stock", () => {
  test("sac de 25 kg et vente au détail", () => {
    const state = reduceAll([
      rice(),
      entry("e1", "2026-10-01T08:00:00.000Z", "sac", "sac de 25 kg", 25, 2, 15000),
      sale("s1", "2026-10-01T12:00:00.000Z", "kg", "kg", 1, 3, 700),
    ]);
    expect(state.products.rice.stockBase).toBe(47);
    expect(state.products.rice.avgCost).toBe(600);
    expect(state.sales.s1.total).toBe(2100);
    expect(state.sales.s1.cost).toBe(1800);
    expect(state.sales.s1.profit).toBe(300);
  });

  test("la vente est bloquée quand le stock ne suffit pas", () => {
    const state = reduceAll([
      rice(),
      entry("e1", "2026-10-01T08:00:00.000Z", "sac", "sac de 25 kg", 25, 2, 15000),
      sale("s1", "2026-10-01T12:00:00.000Z", "kg", "kg", 1, 3, 700),
    ]);
    const product = state.products.rice;
    expect(() => assertEnoughStock([{ product, baseQuantity: toBaseQuantity(2, 25) }])).toThrow(StockError);
    expect(() => assertEnoughStock([{ product, baseQuantity: toBaseQuantity(2, 25) }])).toThrow(/Stock insuffisant/);
    expect(() => assertEnoughStock([{ product, baseQuantity: 47 }])).not.toThrow();
  });

  test("les lots sont consommés par date de péremption la plus proche", () => {
    const state = reduceAll([
      rice(),
      entry("late", "2026-10-01T08:00:00.000Z", "kg", "kg", 1, 5, 500, "2026-11-01"),
      entry("soon", "2026-10-02T08:00:00.000Z", "kg", "kg", 1, 4, 500, "2026-10-28"),
      entry("plain", "2026-10-03T08:00:00.000Z", "kg", "kg", 1, 10, 500, null),
      sale("s1", "2026-10-04T08:00:00.000Z", "kg", "kg", 1, 6, 700),
    ]);
    expect(state.lots.soon.remainingBase).toBe(0);
    expect(state.lots.late.remainingBase).toBe(3);
    expect(state.lots.plain.remainingBase).toBe(10);
    expect(state.products.rice.stockBase).toBe(13);
    expect(isLowStock(state.products.rice)).toBe(false);
  });

  test("deux ventes hors ligne peuvent rendre le stock négatif au rejeu", () => {
    const state = reduceAll([
      rice(),
      entry("e1", "2026-10-01T08:00:00.000Z", "kg", "kg", 1, 5, 400),
      sale("a", "2026-10-01T10:00:00.000Z", "kg", "kg", 1, 4, 700),
      sale("b", "2026-10-01T10:05:00.000Z", "kg", "kg", 1, 4, 700),
    ]);
    expect(state.products.rice.stockBase).toBe(-3);
    expect(state.sales.a.profit).toBe(4 * (700 - 400));
    expect(state.sales.b.profit).toBe(4 * (700 - 400));
  });

  test("le crédit augmente le solde et le remboursement le diminue", () => {
    const ops = [
      rice(),
      entry("e1", "2026-10-01T08:00:00.000Z", "kg", "kg", 1, 10, 400),
      customer(),
      creditSale(),
      repayment(),
    ];
    const state = reduceAll(ops);
    expect(customerBalance(state, "c1")).toBe(700);
    expect(state.sales.credit.paymentMethod).toBe("credit");
    const cash = reduceAll([
      ...ops,
      sale("cash", "2026-10-03T08:00:00.000Z", "kg", "kg", 1, 1, 700),
    ]);
    expect(customerBalance(cash, "c1")).toBe(700);
  });

  test("l'exemple de la supérette reste cohérent", () => {
    const state = reduceAll(buildDemoOperations(new Date("2026-10-24T18:00:00.000Z")));
    const stocks = Object.values(state.products);
    expect(stocks.every((product) => product.stockBase >= 0)).toBe(true);
    expect(isLowStock(state.products["prd-sel"])).toBe(true);
    expect(state.lots["ent-yaourt"].remainingBase).toBeGreaterThan(0);
    expect(state.lots["ent-yaourt"].expiryDate).toBe("2026-10-28");
    const todaySales = Object.values(state.sales).filter((sale) => sale.createdAt.startsWith("2026-10-24"));
    expect(todaySales.length).toBe(6);
    expect(todaySales.reduce((sum, sale) => sum + sale.total, 0)).toBeGreaterThan(0);
    expect(todaySales.reduce((sum, sale) => sum + sale.profit, 0)).toBeGreaterThan(0);
  });

  test("un produit jamais approvisionné n'est pas signalé en stock bas", () => {
    const fresh = reduceAll([rice()]);
    expect(fresh.products.rice.stockBase).toBe(0);
    expect(fresh.products.rice.avgCost).toBe(0);
    expect(isLowStock(fresh.products.rice)).toBe(false);

    const soldOut = reduceAll([
      rice(),
      entry("e1", "2026-10-01T08:00:00.000Z", "kg", "kg", 1, 2, 400),
      sale("s1", "2026-10-01T12:00:00.000Z", "kg", "kg", 1, 2, 700),
    ]);
    expect(soldOut.products.rice.stockBase).toBe(0);
    expect(soldOut.products.rice.avgCost).toBeGreaterThan(0);
    expect(isLowStock(soldOut.products.rice)).toBe(true);
  });
});

function rice(): SyncOperation {
  const payload: ProductInput = {
    id: "rice",
    name: "Riz parfumé",
    category: "Épicerie",
    barcode: "",
    baseUnitName: "kg",
    lowStockThreshold: 5,
    units: [
      { id: "kg", name: "kg", factor: 1, salePrice: 700 },
      { id: "sac", name: "sac de 25 kg", factor: 25, salePrice: 16000 },
    ],
    updatedAt: "2026-09-01T00:00:00.000Z",
    archived: false,
  };
  return { id: "op-rice", type: "product.upsert", payload, createdAt: payload.updatedAt, deviceId: "test" };
}

function entry(
  id: string,
  createdAt: string,
  unitId: string,
  unitName: string,
  factor: number,
  quantity: number,
  purchaseCost: number,
  expiryDate: string | null = null,
): SyncOperation {
  const payload: StockEntryInput = {
    id,
    createdAt,
    businessDate: createdAt.slice(0, 10),
    productId: "rice",
    productName: "Riz parfumé",
    supplierName: "Adjamé",
    unitId,
    unitName,
    factor,
    quantity,
    purchaseCost,
    expiryDate,
    sellerId: "awa",
    sellerName: "Awa",
  };
  return { id: `op-${id}`, type: "stock.entry", payload, createdAt, deviceId: "test" };
}

function sale(
  id: string,
  createdAt: string,
  unitId: string,
  unitName: string,
  factor: number,
  quantity: number,
  unitPrice: number,
): SyncOperation {
  const payload: SaleInput = {
    id,
    createdAt,
    sellerId: "awa",
    sellerName: "Awa",
    paymentMethod: "especes",
    customerId: null,
    customerName: null,
    lines: [{ productId: "rice", productName: "Riz parfumé", unitId, unitName, factor, quantity, unitPrice }],
  };
  return { id: `op-${id}`, type: "sale.create", payload, createdAt, deviceId: "test" };
}

function customer(): SyncOperation {
  const payload: Customer = {
    id: "c1",
    name: "Mariam",
    phone: "",
    note: "",
    updatedAt: "2026-10-01T09:00:00.000Z",
    archived: false,
  };
  return { id: "op-c", type: "customer.upsert", payload, createdAt: payload.updatedAt, deviceId: "test" };
}

function creditSale(): SyncOperation {
  const payload: SaleInput = {
    id: "credit",
    createdAt: "2026-10-02T09:00:00.000Z",
    sellerId: "awa",
    sellerName: "Awa",
    paymentMethod: "credit",
    customerId: "c1",
    customerName: "Mariam",
    lines: [{ productId: "rice", productName: "Riz parfumé", unitId: "kg", unitName: "kg", factor: 1, quantity: 2, unitPrice: 700 }],
  };
  return { id: "op-credit", type: "sale.create", payload, createdAt: payload.createdAt, deviceId: "test" };
}

function repayment(): SyncOperation {
  const payload: Repayment = {
    id: "r1",
    createdAt: "2026-10-02T18:00:00.000Z",
    customerId: "c1",
    customerName: "Mariam",
    amount: 700,
    paymentMethod: "especes",
    sellerId: "awa",
    sellerName: "Awa",
  };
  return { id: "op-r", type: "repayment.create", payload, createdAt: payload.createdAt, deviceId: "test" };
}
