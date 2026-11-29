import { strToU8, zipSync } from "fflate";
import { describe, expect, test } from "vitest";
import { buildImportOperations, importId, parseNumber, planImport, templateCsv } from "./importProducts";
import { reduceAll } from "./reduce";
import { parseCsv, readXlsx } from "./tabular";
import { validateProduct, validateStockEntry } from "./validate";
import type { ProductInput, StockEntryInput } from "./types";

const context = { sellerId: "s1", sellerName: "Awa", deviceId: "d1", now: new Date("2026-10-01T08:00:00.000Z"), businessDate: "2026-10-01" };

describe("lecture de fichiers", () => {
  test("CSV avec point-virgule, guillemets et BOM", () => {
    const table = parseCsv('﻿Nom;Prix\r\n"Lait; entier";500\r\n"Dit ""bonjour""";300\r\n\r\n');
    expect(table).toEqual([["Nom", "Prix"], ["Lait; entier", "500"], ['Dit "bonjour"', "300"]]);
  });

  test("CSV avec virgules", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });

  test("xlsx : chaînes partagées, nombres et cellules vides", () => {
    const sheet =
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row>' +
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Riz &amp; Co</t></is></c><c r="B2"><v>1500</v></c><c r="D2"><v>12.5</v></c></row></sheetData></worksheet>';
    const shared = "<sst><si><t>Nom</t></si><si><t>Prix de vente</t></si><si><r><t>Quan</t></r><r><t>tité</t></r></si></sst>";
    const file = zipSync({ "xl/worksheets/sheet1.xml": strToU8(sheet), "xl/sharedStrings.xml": strToU8(shared) });
    expect(readXlsx(file)).toEqual([["Nom", "Prix de vente", "", "Quantité"], ["Riz & Co", "1500", "", "12.5"]]);
  });

  test("un fichier qui n'est pas un xlsx est refusé", () => {
    expect(() => readXlsx(strToU8("pas un zip"))).toThrow(/xlsx/);
  });
});

describe("nombres", () => {
  test.each([
    ["1500", 1500],
    ["1 500", 1500],
    ["1.500", 1500],
    ["1500 F", 1500],
    ["12,5", 12.5],
    ["", null],
  ])("%s", (raw, expected) => expect(parseNumber(raw)).toBe(expected));
  test("illisible", () => expect(parseNumber("abc")).toBeNaN());
});

const header = ["Nom", "Catégorie", "Prix de vente", "Unité", "Seuil d'alerte", "Code-barres", "Quantité initiale", "Prix d'achat"];

describe("aperçu de l'import", () => {
  test("lignes valides, avec stock et sans prix d'achat", () => {
    const plan = planImport(
      [header, ["Eau 1,5 L", "boissons", "400", "bouteille", "12", "6001", "48", "250"], ["Sucre", "Épicerie", "1300", "kg", "", "", "20", ""]],
      [],
    );
    expect(plan.counts).toEqual({ ok: 2, duplicate: 0, error: 0, withStock: 2 });
    expect(plan.rows[0].draft).toMatchObject({ category: "Boissons", salePrice: 400, quantity: 48, purchaseCost: 250, threshold: 12 });
    expect(plan.rows[1].warnings.join(" ")).toMatch(/Sans prix d'achat/);
    expect(plan.rows[1].draft?.threshold).toBeNull();
  });

  test("erreurs : prix manquant, catégorie inconnue, code-barres scientifique", () => {
    const plan = planImport(
      [
        header,
        ["Sans prix", "Autre", "", "", "", "", "", ""],
        ["Mauvaise catégorie", "Jouets", "500", "", "", "", "", ""],
        ["Excel", "Autre", "500", "", "", "6.001E+12", "", ""],
        ["", "Autre", "500", "", "", "", "", ""],
      ],
      [],
    );
    expect(plan.counts.error).toBe(4);
    expect(plan.rows[0].errors).toContain("Prix de vente manquant");
    expect(plan.rows[1].errors[0]).toMatch(/Catégorie inconnue « Jouets »/);
    expect(plan.rows[2].errors[0]).toMatch(/notation scientifique/);
    expect(plan.rows[3].errors).toContain("Nom manquant");
  });

  test("doublons : avec l'existant et dans le fichier ; code-barres déjà pris = erreur", () => {
    const plan = planImport(
      [header, ["EAU 1,5 l", "Boissons", "400", "", "", "111", "", ""], ["Pain", "Autre", "100", "", "", "", "", ""], ["pain", "Autre", "100", "", "", "", "", ""], ["Autre", "Autre", "100", "", "", "111", "", ""]],
      [{ name: "Eau 1,5 L", barcode: "", archived: false }],
    );
    expect(plan.rows.map((row) => row.status)).toEqual(["duplicate", "ok", "duplicate", "error"]);
    expect(plan.rows[0].duplicateOf).toBe("Eau 1,5 L");
  });

  test("un produit archivé ne bloque pas", () => {
    const plan = planImport([header, ["Eau", "Boissons", "400", "", "", "", "", ""]], [{ name: "Eau", barcode: "", archived: true }]);
    expect(plan.counts.ok).toBe(1);
  });

  test("colonnes obligatoires manquantes", () => {
    expect(planImport([["Produit", "Stock"], ["a", "1"]], []).missingColumns).toEqual(["Prix de vente"]);
    expect(planImport([], []).missingColumns).toEqual(["Nom", "Prix de vente"]);
  });

  test("le modèle téléchargeable est lui-même importable sans erreur", () => {
    const plan = planImport(parseCsv(templateCsv()), []);
    expect(plan.counts.error).toBe(0);
    expect(plan.counts.ok).toBe(2);
  });
});

describe("opérations produites", () => {
  const rows = planImport(
    [header, ["Eau", "Boissons", "400", "bouteille", "12", "", "48", "250"], ["Sucre", "Épicerie", "1300", "kg", "", "", "20", ""], ["Savon", "Hygiène", "250", "", "", "", "", ""]],
    [],
  ).rows;

  test("produit + entrée de stock « Inventaire initial » quand il y a une quantité", () => {
    const ops = buildImportOperations(rows, context);
    expect(ops.map((op) => op.type)).toEqual(["product.upsert", "stock.entry", "product.upsert", "stock.entry", "product.upsert"]);
    const entry = ops[1].payload as StockEntryInput;
    expect(entry).toMatchObject({ supplierName: "Inventaire initial", quantity: 48, purchaseCost: 250, factor: 1 });
    for (const op of ops) {
      if (op.type === "product.upsert") expect(validateProduct(op.payload as ProductInput)).toBeNull();
      else expect(validateStockEntry(op.payload as StockEntryInput)).toBeNull();
    }
  });

  test("les identifiants sont stables : le même fichier ne double rien", () => {
    const first = buildImportOperations(rows, context);
    const second = buildImportOperations(rows, context);
    expect(first.map((op) => op.id)).toEqual(second.map((op) => op.id));
    expect(importId(rows[0].draft!)).toBe(importId({ ...rows[0].draft! }));
    expect(new Set(first.map((op) => op.id)).size).toBe(first.length);
  });

  test("les doublons et les erreurs sont écartés sauf demande explicite", () => {
    const plan = planImport([header, ["Eau", "Boissons", "400", "", "", "", "", ""], ["Mauvais", "Jouets", "1", "", "", "", "", ""]], [{ name: "eau", barcode: "", archived: false }]);
    expect(buildImportOperations(plan.rows, context)).toHaveLength(0);
    expect(buildImportOperations(plan.rows, context, true)).toHaveLength(1);
  });

  test("après import : stock et CUMP corrects ; sans prix d'achat le CUMP ne bouge pas", () => {
    const state = reduceAll(buildImportOperations(rows, context));
    const water = Object.values(state.products).find((product) => product.name === "Eau")!;
    const sugar = Object.values(state.products).find((product) => product.name === "Sucre")!;
    expect(water).toMatchObject({ stockBase: 48, avgCost: 250 });
    expect(sugar).toMatchObject({ stockBase: 20, avgCost: 0 });
    expect(Object.values(state.stockEntries).filter((entry) => entry.costMissing)).toHaveLength(1);
  });
});

describe("entrée sans prix d'achat", () => {
  const product: ProductInput = { id: "p", name: "P", category: "Autre", barcode: "", baseUnitName: "u", lowStockThreshold: 1, units: [{ id: "u", name: "u", factor: 1, salePrice: 100 }], updatedAt: "2026-10-01T00:00:00.000Z", archived: false };
  const entry = (id: string, at: string, quantity: number, purchaseCost: number | null): StockEntryInput => ({
    id, createdAt: at, businessDate: "2026-10-01", productId: "p", productName: "P", supplierName: "F", unitId: "u", unitName: "u", factor: 1, quantity, purchaseCost, expiryDate: null, sellerId: "s", sellerName: "S",
  });
  const op = (e: StockEntryInput) => ({ id: e.id, type: "stock.entry" as const, payload: e, createdAt: e.createdAt, deviceId: "d" });

  test("le CUMP existant est conservé", () => {
    const state = reduceAll([
      { id: "po", type: "product.upsert", payload: product, createdAt: "2026-10-01T00:00:00.000Z", deviceId: "d" },
      op(entry("e1", "2026-10-01T01:00:00.000Z", 10, 200)),
      op(entry("e2", "2026-10-01T02:00:00.000Z", 10, null)),
    ]);
    expect(state.products.p).toMatchObject({ stockBase: 20, avgCost: 200 });
    expect(state.stockEntries.e2).toMatchObject({ costMissing: true, totalCost: 0, purchaseCost: null });
  });

  test("validation : null accepté, nombre à virgule refusé", () => {
    expect(validateStockEntry(entry("e", "2026-10-01T00:00:00.000Z", 1, null))).toBeNull();
    expect(validateStockEntry(entry("e", "2026-10-01T00:00:00.000Z", 1, 12.5))).toMatch(/entier/);
  });
});
