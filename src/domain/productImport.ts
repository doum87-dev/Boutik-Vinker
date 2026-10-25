import type { CatalogueArticle } from "./catalogue";
import { CATEGORIES, type ProductInput, type ProductUnit } from "./types";
import { validateProduct } from "./validate";

export interface ProductImportPlan {
  products: ProductInput[];
  skipped: string[];
  errors: string[];
}

export interface ExistingBarcode {
  barcode: string;
  name: string;
}

/** Compare les noms sans accents, sans ligatures et sans tenir compte de la casse. */
export function normalizeName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/\s+/g, " ");
}

export function planCatalogueImport(options: {
  articles: CatalogueArticle[];
  selectedKeys: Iterable<string>;
  existingNames: Iterable<string>;
  now: string;
  createId: () => string;
}): ProductImportPlan {
  const selected = new Set(options.selectedKeys);
  const existing = new Set([...options.existingNames].map(normalizeName));
  const seen = new Set<string>();
  const products: ProductInput[] = [];
  const skipped: string[] = [];

  for (const article of options.articles) {
    if (!selected.has(article.key)) continue;
    const key = normalizeName(article.name);
    if (existing.has(key) || seen.has(key)) {
      skipped.push(article.name);
      continue;
    }
    seen.add(key);
    const base = article.units.find((unit) => Math.abs(unit.factor - 1) < 1e-9);
    products.push({
      id: options.createId(),
      name: article.name,
      category: article.category,
      barcode: "",
      baseUnitName: base?.name ?? article.units[0]?.name ?? "",
      lowStockThreshold: article.lowStockThreshold,
      units: article.units.map((unit) => ({
        id: options.createId(),
        name: unit.name,
        factor: unit.factor,
        salePrice: unit.salePrice,
      })),
      updatedAt: options.now,
      archived: false,
    });
  }

  return { products, skipped, errors: [] };
}

const CSV_HEADER = "nom;catégorie;code-barres;seuil;unité;facteur;prix";

export function productCsvTemplate(): string {
  return [
    CSV_HEADER,
    "Eau minérale Awa 1,5 L;Boissons;;6;bouteille;1;400",
    "Eau minérale Awa 1,5 L;Boissons;;6;paquet de 6;6;2200",
    "Riz parfumé;Épicerie;;10;kg;1;700",
    "Riz parfumé;Épicerie;;10;sac de 25 kg;25;16500",
    "Huile végétale;Huiles & condiments;;2;bouteille 1 L;1;1500",
    "Huile végétale;Huiles & condiments;;2;bidon 5 L;5;7000",
  ].join("\r\n") + "\r\n";
}

export function exportProductsCsv(
  products: Array<Pick<ProductInput, "name" | "category" | "barcode" | "lowStockThreshold" | "units">>,
): string {
  const lines = [CSV_HEADER];
  for (const product of products) {
    const units = [...product.units].sort((a, b) => a.factor - b.factor || a.name.localeCompare(b.name, "fr"));
    for (const unit of units) {
      lines.push(
        [
          csvCell(product.name),
          csvCell(product.category),
          csvCell(product.barcode),
          String(product.lowStockThreshold),
          csvCell(unit.name),
          String(unit.factor),
          String(unit.salePrice),
        ].join(";"),
      );
    }
  }
  return `${lines.join("\r\n")}\r\n`;
}

export function parseProductCsv(
  text: string,
  options: {
    existingNames: Iterable<string>;
    existingBarcodes: ExistingBarcode[];
    now: string;
    createId: () => string;
  },
): ProductImportPlan {
  const cleaned = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = cleaned.split("\n");
  const filled = rawLines
    .map((line, index) => ({ line, number: index + 1 }))
    .filter((row) => row.line.trim() !== "");
  if (!filled.length) return { products: [], skipped: [], errors: ["Le fichier est vide."] };

  const delimiter = detectDelimiter(filled[0].line);
  const header = splitCsvLine(filled[0].line, delimiter);
  const columns = header.map(columnId);
  const required = ["nom", "categorie", "code", "seuil", "unite", "facteur", "prix"];
  if (required.some((id) => !columns.includes(id))) {
    return {
      products: [],
      skipped: [],
      errors: ["Colonnes attendues : nom, catégorie, code-barres, seuil, unité, facteur, prix."],
    };
  }

  const existing = new Set([...options.existingNames].map(normalizeName));
  const barcodeOwner = new Map(
    options.existingBarcodes
      .filter((item) => item.barcode.trim())
      .map((item) => [item.barcode.trim(), item.name]),
  );
  const seenBarcode = new Map<string, string>();
  const groups = new Map<string, { name: string; rows: ParsedRow[] }>();
  const order: string[] = [];
  const errors: string[] = [];

  for (const source of filled.slice(1)) {
    const cells = splitCsvLine(source.line, delimiter);
    const nom = cell(cells, columns, "nom");
    if (!nom) {
      errors.push(`Ligne ${source.number} : le nom est vide.`);
      continue;
    }
    const key = normalizeName(nom);
    let group = groups.get(key);
    if (!group) {
      group = { name: nom, rows: [] };
      groups.set(key, group);
      order.push(key);
    }
    group.rows.push({
      line: source.number,
      categorie: cell(cells, columns, "categorie"),
      code: cell(cells, columns, "code"),
      seuil: cell(cells, columns, "seuil"),
      unite: cell(cells, columns, "unite"),
      facteur: cell(cells, columns, "facteur"),
      prix: cell(cells, columns, "prix"),
    });
  }

  const products: ProductInput[] = [];
  const skipped: string[] = [];

  for (const key of order) {
    const group = groups.get(key)!;
    if (existing.has(key)) {
      skipped.push(group.name);
      continue;
    }
    const built = buildProduct(group, options.now, options.createId);
    if (built.error) {
      errors.push(built.error);
      continue;
    }
    const product = built.product;
    if (product.barcode) {
      const owner = barcodeOwner.get(product.barcode) ?? seenBarcode.get(product.barcode);
      if (owner && normalizeName(owner) !== key) {
        errors.push(`Le code-barres ${product.barcode} est déjà utilisé par ${owner}.`);
        continue;
      }
      seenBarcode.set(product.barcode, product.name);
    }
    products.push(product);
  }

  return { products, skipped, errors };
}

interface ParsedRow {
  line: number;
  categorie: string;
  code: string;
  seuil: string;
  unite: string;
  facteur: string;
  prix: string;
}

function buildProduct(
  group: { name: string; rows: ParsedRow[] },
  now: string,
  createId: () => string,
): { product: ProductInput; error: string | null } {
  let category = "";
  let barcode = "";
  let threshold: number | null = null;
  const units: ProductUnit[] = [];

  for (const row of group.rows) {
    if (row.categorie) {
      const matched = matchCategory(row.categorie);
      if (!matched) return { product: emptyProduct(), error: `Ligne ${row.line} : catégorie inconnue « ${row.categorie} » pour ${group.name}.` };
      if (!category) category = matched;
      else if (category !== matched) {
        return { product: emptyProduct(), error: `Ligne ${row.line} : la catégorie de ${group.name} change.` };
      }
    }
    if (row.code) {
      if (!barcode) barcode = row.code;
      else if (barcode !== row.code) {
        return { product: emptyProduct(), error: `Ligne ${row.line} : le code-barres de ${group.name} change.` };
      }
    }
    if (row.seuil) {
      const value = parseWhole(row.seuil);
      if (value === null) return { product: emptyProduct(), error: `Ligne ${row.line} : seuil invalide pour ${group.name}.` };
      if (threshold === null) threshold = value;
      else if (threshold !== value) {
        return { product: emptyProduct(), error: `Ligne ${row.line} : le seuil de ${group.name} change.` };
      }
    }
    if (!row.unite) return { product: emptyProduct(), error: `Ligne ${row.line} : unité manquante pour ${group.name}.` };
    const factor = parseFactor(row.facteur);
    if (factor === null) return { product: emptyProduct(), error: `Ligne ${row.line} : facteur invalide pour ${group.name}.` };
    const price = parseWhole(row.prix);
    if (price === null) return { product: emptyProduct(), error: `Ligne ${row.line} : le prix doit être un nombre entier de francs CFA (${group.name}).` };
    units.push({ id: createId(), name: row.unite, factor, salePrice: price });
  }

  if (!category) return { product: emptyProduct(), error: `${group.name} : catégorie manquante.` };

  const product: ProductInput = {
    id: createId(),
    name: group.name,
    category,
    barcode,
    baseUnitName: units.find((unit) => Math.abs(unit.factor - 1) < 1e-9)?.name ?? "",
    lowStockThreshold: threshold ?? 5,
    units,
    updatedAt: now,
    archived: false,
  };
  const message = validateProduct(product);
  if (message) return { product, error: `${group.name} : ${message}` };
  return { product, error: null };
}

function emptyProduct(): ProductInput {
  return {
    id: "",
    name: "",
    category: "",
    barcode: "",
    baseUnitName: "",
    lowStockThreshold: 0,
    units: [],
    updatedAt: "",
    archived: false,
  };
}

function matchCategory(value: string): string | null {
  const key = normalizeName(value);
  return CATEGORIES.find((category) => normalizeName(category) === key) ?? null;
}

function columnId(cellValue: string): string | null {
  const key = normalizeName(cellValue).replace(/[_-]+/g, " ");
  if (key === "nom" || key === "name") return "nom";
  if (key === "categorie" || key === "category") return "categorie";
  if (key === "code barres" || key === "codebarres" || key === "barcode" || key === "ean") return "code";
  if (key === "seuil" || key === "seuil d alerte") return "seuil";
  if (key === "unite" || key === "unite de vente") return "unite";
  if (key === "facteur" || key === "facteur de conversion") return "facteur";
  if (key === "prix" || key === "prix de vente") return "prix";
  return null;
}

function cell(cells: string[], columns: Array<string | null>, id: string): string {
  const index = columns.indexOf(id);
  return (cells[index] ?? "").trim();
}

function parseWhole(raw: string): number | null {
  const cleaned = raw.replace(/[\s\u00a0\u202f]/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  return Number(cleaned);
}

function parseFactor(raw: string): number | null {
  const text = raw.trim().replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || !(value > 0)) return null;
  return value;
}

function detectDelimiter(line: string): "," | ";" {
  return countOutsideQuotes(line, ";") >= countOutsideQuotes(line, ",") ? ";" : ",";
}

function countOutsideQuotes(line: string, char: string): number {
  let count = 0;
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const current = line[index];
    if (current === '"') {
      if (quoted && line[index + 1] === '"') {
        index += 1;
        continue;
      }
      quoted = !quoted;
    } else if (!quoted && current === char) count += 1;
  }
  return count;
}

export function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const currentChar = line[index];
    if (quoted) {
      if (currentChar === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else quoted = false;
      } else current += currentChar;
    } else if (currentChar === '"') quoted = true;
    else if (currentChar === delimiter) {
      cells.push(current.trim());
      current = "";
    } else current += currentChar;
  }
  cells.push(current.trim());
  return cells;
}

function csvCell(value: string): string {
  if (/[;"\n\r,]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}
