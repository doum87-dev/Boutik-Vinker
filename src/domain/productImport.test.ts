import { describe, expect, test } from "vitest";
import { STARTER_CATALOGUE } from "./catalogue";
import {
  exportProductsCsv,
  normalizeName,
  parseProductCsv,
  planCatalogueImport,
  productCsvTemplate,
} from "./productImport";
import { toBaseQuantity } from "./units";
import { validateProduct } from "./validate";

const NOW = "2026-10-25T00:00:00.000Z";

function ids() {
  let n = 0;
  return () => `id-${++n}`;
}

function planAll(existingNames: string[] = [], selected = STARTER_CATALOGUE.map((article) => article.key)) {
  return planCatalogueImport({
    articles: STARTER_CATALOGUE,
    selectedKeys: selected,
    existingNames,
    now: NOW,
    createId: ids(),
  });
}

describe("catalogue de départ", () => {
  test("propose entre 40 et 60 articles valides, sans code-barres", () => {
    expect(STARTER_CATALOGUE.length).toBeGreaterThanOrEqual(40);
    expect(STARTER_CATALOGUE.length).toBeLessThanOrEqual(60);
    const names = new Set<string>();
    for (const article of STARTER_CATALOGUE) {
      const key = normalizeName(article.name);
      expect(names.has(key), article.name).toBe(false);
      names.add(key);
      expect(article.units.filter((unit) => unit.factor === 1)).toHaveLength(1);
    }
    const plan = planAll();
    expect(plan.errors).toEqual([]);
    expect(plan.skipped).toEqual([]);
    expect(plan.products).toHaveLength(STARTER_CATALOGUE.length);
    for (const product of plan.products) {
      expect(validateProduct(product)).toBeNull();
      expect(product.barcode).toBe("");
      expect(product.archived).toBe(false);
    }
  });

  test("ignore un nom déjà présent, accents et casse compris", () => {
    const plan = planAll(["eau minerale awa 1,5 l"]);
    expect(plan.products.some((product) => normalizeName(product.name) === "eau minerale awa 1,5 l")).toBe(false);
    expect(plan.skipped).toEqual(["Eau minérale Awa 1,5 L"]);
    expect(plan.products).toHaveLength(STARTER_CATALOGUE.length - 1);
  });

  test("convertit le paquet de 6, le sac de 25 kg et le bidon de 5 L", () => {
    const plan = planAll();
    const awa = plan.products.find((product) => product.name === "Eau minérale Awa 1,5 L");
    const riz = plan.products.find((product) => product.name === "Riz parfumé");
    const huile = plan.products.find((product) => product.name === "Huile végétale");
    expect(awa).toBeTruthy();
    expect(riz).toBeTruthy();
    expect(huile).toBeTruthy();
    const pack = awa!.units.find((unit) => unit.factor === 6)!;
    const sac = riz!.units.find((unit) => unit.factor === 25)!;
    const bidon = huile!.units.find((unit) => unit.factor === 5)!;
    expect(pack.name).toBe("paquet de 6");
    expect(sac.name).toBe("sac de 25 kg");
    expect(bidon.name).toBe("bidon 5 L");
    expect(toBaseQuantity(1, pack.factor)).toBe(6);
    expect(toBaseQuantity(2, sac.factor)).toBe(50);
    expect(toBaseQuantity(1, bidon.factor)).toBe(5);
    expect(awa!.units.find((unit) => unit.factor === 1)?.salePrice).toBe(400);
    expect(riz!.units.find((unit) => unit.factor === 1)?.salePrice).toBe(700);
    expect(huile!.units.find((unit) => unit.factor === 1)?.salePrice).toBe(1500);
  });

  test("n'importe que les articles cochés", () => {
    const awa = STARTER_CATALOGUE.find((article) => article.key === "awa-15")!;
    const plan = planAll([], [awa.key]);
    expect(plan.products.map((product) => product.name)).toEqual([awa.name]);
    expect(plan.skipped).toEqual([]);
  });
});

describe("import CSV", () => {
  test("regroupe les unités et laisse de côté un nom déjà présent", () => {
    const csv = [
      "nom;catégorie;code-barres;seuil;unité;facteur;prix",
      "Eau minérale Awa 1,5 L;Boissons;;6;bouteille;1;400",
      "Eau minérale Awa 1,5 L;Boissons;;6;paquet de 6;6,0;2200",
      "Riz parfumé;Épicerie;;10;kg;1;700",
      "Riz parfumé;Épicerie;;10;sac de 25 kg;25,0;16500",
    ].join("\n");
    const result = parseProductCsv(csv, {
      existingNames: ["EAU MINERALE AWA 1,5 L"],
      existingBarcodes: [],
      now: NOW,
      createId: ids(),
    });
    expect(result.errors).toEqual([]);
    expect(result.skipped).toEqual(["Eau minérale Awa 1,5 L"]);
    expect(result.products).toHaveLength(1);
    expect(result.products[0].name).toBe("Riz parfumé");
    expect(result.products[0].units.map((unit) => unit.factor)).toEqual([1, 25]);
    expect(toBaseQuantity(1, result.products[0].units[1].factor)).toBe(25);
  });

  test("accepte la virgule, les guillemets et un prix avec espace", () => {
    const csv = [
      "nom,catégorie,code-barres,seuil,unité,facteur,prix",
      '"Eau minérale Awa 1,5 L",Boissons,6181000000011,6,bouteille,1,400',
      '"Eau minérale Awa 1,5 L",Boissons,6181000000011,6,"paquet de 6",6,"2 200"',
    ].join("\n");
    const result = parseProductCsv(`\uFEFF${csv}`, {
      existingNames: [],
      existingBarcodes: [],
      now: NOW,
      createId: ids(),
    });
    expect(result.errors).toEqual([]);
    expect(result.products).toHaveLength(1);
    expect(result.products[0].barcode).toBe("6181000000011");
    expect(result.products[0].lowStockThreshold).toBe(6);
    expect(result.products[0].units.map((unit) => [unit.name, unit.factor, unit.salePrice])).toEqual([
      ["bouteille", 1, 400],
      ["paquet de 6", 6, 2200],
    ]);
  });

  test("signale une ligne invalide et garde les produits corrects", () => {
    const csv = [
      "nom;catégorie;code-barres;seuil;unité;facteur;prix",
      "Mystère;Inconnue;;1;pièce;1;100",
      "Sel iodé;Épicerie;;8;sachet;1;200",
      "Sel iodé;Épicerie;;8;boîte;1;500",
      "Sucre en poudre;Épicerie;;5;kg;1;650",
    ].join("\n");
    const result = parseProductCsv(csv, {
      existingNames: [],
      existingBarcodes: [],
      now: NOW,
      createId: ids(),
    });
    expect(result.products.map((product) => product.name)).toEqual(["Sucre en poudre"]);
    expect(result.errors.some((error) => error.includes("Mystère"))).toBe(true);
    expect(result.errors.some((error) => error.includes("Sel iodé") && error.includes("facteur 1"))).toBe(true);
  });

  test("refuse un code-barres déjà utilisé et réimporte le modèle", () => {
    const clash = parseProductCsv(productCsvTemplate(), {
      existingNames: [],
      existingBarcodes: [{ barcode: "999", name: "Déjà là" }],
      now: NOW,
      createId: ids(),
    });
    expect(clash.errors).toEqual([]);
    expect(clash.products.length).toBeGreaterThanOrEqual(3);

    const withCode = parseProductCsv(
      "nom;catégorie;code-barres;seuil;unité;facteur;prix\nSel iodé;Epicerie;999;4;sachet;1;200\n",
      {
        existingNames: [],
        existingBarcodes: [{ barcode: "999", name: "Déjà là" }],
        now: NOW,
        createId: ids(),
      },
    );
    expect(withCode.products).toHaveLength(0);
    expect(withCode.errors[0]).toMatch(/999/);

    const round = parseProductCsv(exportProductsCsv(clash.products), {
      existingNames: [],
      existingBarcodes: [],
      now: NOW,
      createId: ids(),
    });
    expect(round.errors).toEqual([]);
    expect(round.products.map((product) => product.name)).toEqual(clash.products.map((product) => product.name));
    expect(round.products[0].units.map(({ name, factor, salePrice }) => ({ name, factor, salePrice }))).toEqual(
      [...clash.products[0].units]
        .sort((a, b) => a.factor - b.factor || a.name.localeCompare(b.name, "fr"))
        .map(({ name, factor, salePrice }) => ({ name, factor, salePrice })),
    );
  });
});
