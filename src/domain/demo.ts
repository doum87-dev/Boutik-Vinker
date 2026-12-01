import { abidjanDateISO, abidjanStamp, addCalendarDays } from "./dates";
import type { ProductInput, SaleInput, Settings, StockEntryInput, SyncOperation } from "./types";

const DEVICE = "demo-device";

/**
 * Sample supérette. Operation times are relative to "now" so the dashboard
 * always shows today's sales. PINs: Awa 482915 (gérante), Kouamé 736204 (vendeur).
 */
export function buildDemoOperations(now = new Date()): SyncOperation[] {
  const today = abidjanDateISO(now);
  const day = (offset: number, time: string) => abidjanStamp(addCalendarDays(today, offset), time);
  const ops: SyncOperation[] = [];
  const push = (id: string, createdAt: string, type: SyncOperation["type"], payload: unknown) => {
    ops.push({ id, type, payload, createdAt, deviceId: DEVICE });
  };

  const settings: Settings = {
    id: "main",
    storeName: "Supérette Akwaba",
    creditEnabled: false,
    expiryAlertDays: 7,
    updatedAt: day(-30, "08:00:00"),
  };
  push("op-settings", settings.updatedAt, "settings.upsert", settings);
  push("op-awa", day(-30, "08:01:00"), "seller.upsert", {
    id: "seller-awa",
    name: "Awa Koné",
    pin: "482915",
    pinLength: 6,
    role: "owner",
    active: true,
    updatedAt: day(-30, "08:01:00"),
  });
  push("op-kouame", day(-20, "09:00:00"), "seller.upsert", {
    id: "seller-kouame",
    name: "Kouamé Yao",
    pin: "736204",
    pinLength: 6,
    role: "seller",
    active: true,
    updatedAt: day(-20, "09:00:00"),
  });

  const products: ProductInput[] = [
    product("prd-eau", "Eau minérale Awa 1,5 L", "Boissons", "6181234500011", "bouteille", 12, [
      ["unit-eau-bt", "bouteille", 1, 400],
      ["unit-eau-pk", "paquet de 6", 6, 2200],
    ]),
    product("prd-biscuits", "Biscuits sablés", "Épicerie", "", "sachet", 8, [["unit-biscuits", "sachet", 1, 300]]),
    product("prd-yaourt", "Yaourt Dolait", "Produits laitiers", "6181234500035", "pot", 8, [
      ["unit-yaourt", "pot", 1, 250],
      ["unit-yaourt-pk", "pack de 4", 4, 900],
    ]),
    product("prd-huile", "Huile Dinor", "Huiles & condiments", "", "bouteille", 6, [
      ["unit-huile", "bouteille 1 L", 1, 1500],
      ["unit-huile-bidon", "bidon 5 L", 5, 7000],
    ]),
    product("prd-riz", "Riz parfumé", "Épicerie", "", "kg", 10, [
      ["unit-riz-kg", "kg", 1, 700],
      ["unit-riz-sac", "sac de 25 kg", 25, 16500],
    ]),
    product("prd-savon", "Savon Azur", "Hygiène", "", "pièce", 6, [
      ["unit-savon", "pièce", 1, 250],
      ["unit-savon-pk", "paquet de 6", 6, 1400],
    ]),
    product("prd-lessive", "Lessive Bongo", "Hygiène", "", "sachet", 5, [["unit-lessive", "sachet", 1, 500]]),
    product("prd-bonbons", "Bonbons Tom-Tom", "Sucreries", "", "pièce", 20, [
      ["unit-bonbon", "pièce", 1, 25],
      ["unit-bonbon-sach", "sachet de 20", 20, 400],
    ]),
    product("prd-sel", "Sel iodé", "Épicerie", "", "sachet", 8, [["unit-sel", "sachet", 1, 200]]),
    product("prd-sucre", "Sucre en poudre", "Épicerie", "", "kg", 30, [
      ["unit-sucre", "kg", 1, 650],
      ["unit-sucre-carton", "carton de 10 kg", 10, 6000],
    ]),
  ];
  products.forEach((item, index) => {
    const at = day(-40, `10:${String(index).padStart(2, "0")}:00`);
    push(`op-prd-${item.id}`, at, "product.upsert", { ...item, updatedAt: at });
  });

  const entries: Array<Omit<StockEntryInput, "sellerId" | "sellerName"> & { at: string }> = [
    entry("ent-eau-1", day(-35, "07:30:00"), "prd-eau", "Eau minérale Awa 1,5 L", "Brasserie Ivoire", "unit-eau-bt", "bouteille", 1, 48, 250, null),
    entry("ent-eau-2", day(-1, "07:10:00"), "prd-eau", "Eau minérale Awa 1,5 L", "Brasserie Ivoire", "unit-eau-bt", "bouteille", 1, 24, 230, null),
    entry("ent-biscuits", day(-30, "08:00:00"), "prd-biscuits", "Biscuits sablés", "Socobis", "unit-biscuits", "sachet", 1, 36, 180, null),
    entry("ent-yaourt", day(-1, "06:40:00"), "prd-yaourt", "Yaourt Dolait", "Sapled Abidjan", "unit-yaourt", "pot", 1, 24, 140, addCalendarDays(today, 4)),
    entry("ent-huile", day(-32, "09:20:00"), "prd-huile", "Huile Dinor", "SIFCA Distribution", "unit-huile", "bouteille 1 L", 1, 20, 1100, null),
    entry("ent-riz", day(-28, "11:00:00"), "prd-riz", "Riz parfumé", "Grossiste Adjamé", "unit-riz-sac", "sac de 25 kg", 25, 2, 14000, null),
    entry("ent-savon", day(-20, "15:00:00"), "prd-savon", "Savon Azur", "Unilever CI", "unit-savon", "pièce", 1, 30, 140, null),
    entry("ent-lessive", day(-20, "15:05:00"), "prd-lessive", "Lessive Bongo", "Unilever CI", "unit-lessive", "sachet", 1, 18, 320, null),
    entry("ent-bonbons", day(-18, "16:30:00"), "prd-bonbons", "Bonbons Tom-Tom", "Marché de Treichville", "unit-bonbon", "pièce", 1, 80, 10, null),
    entry("ent-sel", day(-6, "10:15:00"), "prd-sel", "Sel iodé", "Marché de Marcory", "unit-sel", "sachet", 1, 3, 120, null),
    entry("ent-sucre", day(-14, "10:45:00"), "prd-sucre", "Sucre en poudre", "Sucaf CI", "unit-sucre", "kg", 1, 25, 480, null),
  ];
  for (const item of entries) {
    push(`op-${item.id}`, item.at, "stock.entry", {
      ...item,
      sellerId: "seller-awa",
      sellerName: "Awa Koné",
    });
  }

  const sales: Array<{ id: string; at: string; sellerId: string; sellerName: string; method: SaleInput["paymentMethod"]; lines: SaleInput["lines"] }> = [
    {
      id: "sale-1",
      at: day(0, "08:15:00"),
      sellerId: "seller-awa",
      sellerName: "Awa Koné",
      method: "especes",
      lines: [line("prd-eau", "Eau minérale Awa 1,5 L", "unit-eau-bt", "bouteille", 1, 4, 400)],
    },
    {
      id: "sale-2",
      at: day(0, "09:05:00"),
      sellerId: "seller-awa",
      sellerName: "Awa Koné",
      method: "orange_money",
      lines: [line("prd-riz", "Riz parfumé", "unit-riz-kg", "kg", 1, 3, 700)],
    },
    {
      id: "sale-3",
      at: day(0, "10:40:00"),
      sellerId: "seller-kouame",
      sellerName: "Kouamé Yao",
      method: "mtn_momo",
      lines: [
        line("prd-biscuits", "Biscuits sablés", "unit-biscuits", "sachet", 1, 2, 300),
        line("prd-yaourt", "Yaourt Dolait", "unit-yaourt", "pot", 1, 2, 250),
      ],
    },
    {
      id: "sale-4",
      at: day(0, "12:20:00"),
      sellerId: "seller-kouame",
      sellerName: "Kouamé Yao",
      method: "wave",
      lines: [line("prd-huile", "Huile Dinor", "unit-huile-bidon", "bidon 5 L", 5, 1, 7000)],
    },
    {
      id: "sale-5",
      at: day(0, "15:10:00"),
      sellerId: "seller-awa",
      sellerName: "Awa Koné",
      method: "moov_money",
      lines: [
        line("prd-savon", "Savon Azur", "unit-savon", "pièce", 1, 3, 250),
        line("prd-lessive", "Lessive Bongo", "unit-lessive", "sachet", 1, 1, 500),
      ],
    },
    {
      id: "sale-6",
      at: day(0, "17:45:00"),
      sellerId: "seller-kouame",
      sellerName: "Kouamé Yao",
      method: "especes",
      lines: [
        line("prd-bonbons", "Bonbons Tom-Tom", "unit-bonbon-sach", "sachet de 20", 20, 1, 400),
        line("prd-sucre", "Sucre en poudre", "unit-sucre", "kg", 1, 2, 650),
        line("prd-eau", "Eau minérale Awa 1,5 L", "unit-eau-pk", "paquet de 6", 6, 1, 2200),
      ],
    },
    {
      id: "sale-week",
      at: day(-3, "18:10:00"),
      sellerId: "seller-awa",
      sellerName: "Awa Koné",
      method: "especes",
      lines: [line("prd-riz", "Riz parfumé", "unit-riz-kg", "kg", 1, 5, 700)],
    },
    {
      id: "sale-month",
      at: day(-15, "13:00:00"),
      sellerId: "seller-kouame",
      sellerName: "Kouamé Yao",
      method: "orange_money",
      lines: [line("prd-huile", "Huile Dinor", "unit-huile", "bouteille 1 L", 1, 2, 1500)],
    },
  ];
  for (const sale of sales) {
    push(`op-${sale.id}`, sale.at, "sale.create", {
      id: sale.id,
      createdAt: sale.at,
      sellerId: sale.sellerId,
      sellerName: sale.sellerName,
      paymentMethod: sale.method,
      customerId: null,
      customerName: null,
      lines: sale.lines,
    } satisfies SaleInput);
  }

  return ops;
}

function product(
  id: string,
  name: string,
  category: string,
  barcode: string,
  baseUnitName: string,
  lowStockThreshold: number,
  units: Array<[string, string, number, number]>,
): ProductInput {
  return {
    id,
    name,
    category,
    barcode,
    baseUnitName,
    lowStockThreshold,
    units: units.map(([unitId, unitName, factor, salePrice]) => ({
      id: unitId,
      name: unitName,
      factor,
      salePrice,
    })),
    updatedAt: "",
    archived: false,
  };
}

function entry(
  id: string,
  at: string,
  productId: string,
  productName: string,
  supplierName: string,
  unitId: string,
  unitName: string,
  factor: number,
  quantity: number,
  purchaseCost: number,
  expiryDate: string | null,
): Omit<StockEntryInput, "sellerId" | "sellerName"> & { at: string } {
  return {
    id,
    at,
    createdAt: at,
    businessDate: at.slice(0, 10),
    productId,
    productName,
    supplierName,
    unitId,
    unitName,
    factor,
    quantity,
    purchaseCost,
    expiryDate,
  };
}

function line(
  productId: string,
  productName: string,
  unitId: string,
  unitName: string,
  factor: number,
  quantity: number,
  unitPrice: number,
): SaleInput["lines"][number] {
  return { productId, productName, unitId, unitName, factor, quantity, unitPrice };
}
