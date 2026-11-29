import { similarNames } from "./names";
import type { Table } from "./tabular";
import { CATEGORIES, type ProductInput, type StockEntryInput, type SyncOperation } from "./types";
import { roundQty } from "./units";

export const INITIAL_SUPPLIER = "Inventaire initial";

export const TEMPLATE_HEADERS = ["Nom", "Catégorie", "Prix de vente", "Unité", "Seuil d'alerte", "Code-barres", "Quantité initiale", "Prix d'achat"] as const;

type Field = "name" | "category" | "price" | "unit" | "threshold" | "barcode" | "quantity" | "cost";

const ALIASES: Record<Field, string[]> = {
  name: ["nom", "produit", "designation", "article", "libelle"],
  category: ["categorie", "famille", "rayon"],
  price: ["prixdevente", "prixvente", "prix", "pv", "prixttc"],
  unit: ["unite", "unitedebase", "unitedevente"],
  threshold: ["seuildalerte", "seuil", "alerte", "seuilalerte", "stockminimum"],
  barcode: ["codebarres", "codebarre", "codeabarres", "ean", "barcode", "gencode"],
  quantity: ["quantiteinitiale", "quantite", "stock", "stockinitial", "qte"],
  cost: ["prixdachat", "prixachat", "cout", "coutdachat", "pa"],
};

export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export interface ImportDraft {
  name: string;
  category: string;
  salePrice: number;
  unit: string;
  /** `null` = follow the category default. */
  threshold: number | null;
  barcode: string;
  quantity: number | null;
  purchaseCost: number | null;
}

export interface ImportRow {
  /** Line number in the file (the header is line 1). */
  line: number;
  status: "ok" | "duplicate" | "error";
  errors: string[];
  warnings: string[];
  /** For a duplicate: what it collides with. */
  duplicateOf?: string;
  draft?: ImportDraft;
  /** Raw name, to show something on rows too broken to have a draft. */
  label: string;
}

export interface ImportPlan {
  rows: ImportRow[];
  missingColumns: string[];
  counts: { ok: number; duplicate: number; error: number; withStock: number };
}

export interface ExistingProduct {
  name: string;
  barcode: string;
  archived: boolean;
}

const CATEGORY_BY_KEY = new Map<string, string>(CATEGORIES.map((category) => [normalizeText(category), category]));
CATEGORY_BY_KEY.set("autres", "Autre");

/** "1 500", "1500 F", "1.500" (thousands) or "12,5" → a number. Empty → null. NaN when unreadable. */
export function parseNumber(raw: string): number | null {
  const cleaned = raw.replace(/[\s  ]/g, "").replace(/f?\s?cfa$|xof$|f$/i, "");
  if (cleaned === "") return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(cleaned)) return Number(cleaned.replace(/[.,]/g, ""));
  if (/^\d+([.,]\d+)?$/.test(cleaned)) return Number(cleaned.replace(",", "."));
  return Number.NaN;
}

export function fnv(text: string, seed: number): string {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Same row → same id, so importing the same file twice never doubles the stock. */
export function importId(draft: ImportDraft): string {
  const key = [normalizeText(draft.name), draft.barcode, normalizeText(draft.category), normalizeText(draft.unit), draft.salePrice, draft.quantity ?? "", draft.purchaseCost ?? ""].join("|");
  return `imp-${fnv(key, 0x811c9dc5)}${fnv(key, 0x1b873593)}`;
}

function mapColumns(header: string[]): { index: Partial<Record<Field, number>>; missing: string[] } {
  const index: Partial<Record<Field, number>> = {};
  header.forEach((cell, position) => {
    const key = normalizeText(cell);
    for (const field of Object.keys(ALIASES) as Field[]) {
      if (index[field] === undefined && ALIASES[field].includes(key)) index[field] = position;
    }
  });
  const missing: string[] = [];
  if (index.name === undefined) missing.push("Nom");
  if (index.price === undefined) missing.push("Prix de vente");
  return { index, missing };
}

export function planImport(table: Table, existing: ExistingProduct[]): ImportPlan {
  const empty: ImportPlan = { rows: [], missingColumns: [], counts: { ok: 0, duplicate: 0, error: 0, withStock: 0 } };
  if (!table.length) return { ...empty, missingColumns: ["Nom", "Prix de vente"] };
  const { index, missing } = mapColumns(table[0]);
  if (missing.length) return { ...empty, missingColumns: missing };

  const nameList: { id: string; name: string }[] = existing.filter((product) => !product.archived).map((product, index) => ({ id: String(index), name: product.name }));
  const knownNames = new Map<string, string>();
  const knownBarcodes = new Map<string, string>();
  for (const product of existing) {
    if (product.archived) continue;
    knownNames.set(normalizeText(product.name), product.name);
    if (product.barcode) knownBarcodes.set(product.barcode, product.name);
  }

  const cell = (row: string[], field: Field): string => (index[field] === undefined ? "" : (row[index[field] as number] ?? "").trim());
  const rows: ImportRow[] = [];

  table.slice(1).forEach((raw, offset) => {
    const line = offset + 2;
    const errors: string[] = [];
    const warnings: string[] = [];
    const name = cell(raw, "name").replace(/\s+/g, " ");

    if (!name) errors.push("Nom manquant");
    else if (name.length > 80) errors.push("Nom trop long (80 caractères maximum)");

    const priceRaw = cell(raw, "price");
    const price = parseNumber(priceRaw);
    if (price === null) errors.push("Prix de vente manquant");
    else if (!Number.isInteger(price) || price < 0) errors.push("Prix de vente invalide (nombre entier de F CFA)");

    let category = "Autre";
    const categoryRaw = cell(raw, "category");
    if (!categoryRaw) warnings.push("Catégorie vide : « Autre » utilisée");
    else {
      const found = CATEGORY_BY_KEY.get(normalizeText(categoryRaw));
      if (found) category = found;
      else errors.push(`Catégorie inconnue « ${categoryRaw} »`);
    }

    const unit = cell(raw, "unit") || "pièce";

    let threshold: number | null = null;
    const thresholdRaw = parseNumber(cell(raw, "threshold"));
    if (thresholdRaw !== null) {
      if (!Number.isFinite(thresholdRaw) || thresholdRaw < 0) errors.push("Seuil d'alerte invalide");
      else threshold = roundQty(thresholdRaw);
    }

    let barcode = cell(raw, "barcode");
    if (/^\d+\.0+$/.test(barcode)) barcode = barcode.replace(/\.0+$/, "");
    if (/^\d(\.\d+)?e\+?\d+$/i.test(barcode)) {
      errors.push("Code-barres illisible (Excel l'a converti en notation scientifique : mettez la colonne au format Texte)");
      barcode = "";
    }

    let quantity: number | null = null;
    const quantityRaw = parseNumber(cell(raw, "quantity"));
    if (quantityRaw !== null) {
      if (!Number.isFinite(quantityRaw) || quantityRaw < 0) errors.push("Quantité initiale invalide");
      else if (quantityRaw > 0) quantity = roundQty(quantityRaw);
    }

    let purchaseCost: number | null = null;
    const costRaw = parseNumber(cell(raw, "cost"));
    if (costRaw !== null) {
      if (!Number.isFinite(costRaw) || costRaw < 0) errors.push("Prix d'achat invalide");
      else if (quantity === null) warnings.push("Prix d'achat ignoré : pas de quantité initiale");
      else {
        purchaseCost = Math.round(costRaw);
        if (purchaseCost !== costRaw) warnings.push(`Prix d'achat arrondi à ${purchaseCost} F`);
      }
    }
    if (quantity !== null && purchaseCost === null && !errors.length) warnings.push("Sans prix d'achat : le coût moyen reste inchangé, à compléter plus tard");

    const label = name || `(ligne ${line})`;
    if (barcode) {
      const clash = knownBarcodes.get(barcode);
      if (clash) errors.push(`Code-barres déjà utilisé par ${clash}`);
    }
    if (errors.length) {
      rows.push({ line, status: "error", errors, warnings, label });
      return;
    }

    const draft: ImportDraft = { name, category, salePrice: price as number, unit, threshold, barcode, quantity, purchaseCost };
    const nameKey = normalizeText(name);
    const sameName = knownNames.get(nameKey);
    if (barcode) knownBarcodes.set(barcode, name);
    if (sameName !== undefined) {
      rows.push({ line, status: "duplicate", errors, warnings, label, draft, duplicateOf: sameName });
      return;
    }
    knownNames.set(nameKey, name);
    const close = similarNames(name, nameList);
    if (close.length) warnings.push(`Nom proche de « ${close[0]} » : vérifiez qu'il ne s'agit pas du même produit`);
    nameList.push({ id: `file-${line}`, name });
    rows.push({ line, status: "ok", errors, warnings, label, draft });
  });

  const counts = {
    ok: rows.filter((row) => row.status === "ok").length,
    duplicate: rows.filter((row) => row.status === "duplicate").length,
    error: rows.filter((row) => row.status === "error").length,
    withStock: rows.filter((row) => row.status === "ok" && row.draft?.quantity).length,
  };
  return { rows, missingColumns: [], counts };
}

export interface ImportContext {
  sellerId: string;
  sellerName: string;
  deviceId: string;
  now?: Date;
  businessDate: string;
}

/** The operations to commit: a product, and when a quantity is given, its opening stock entry. */
export function buildImportOperations(rows: ImportRow[], context: ImportContext, includeDuplicates = false): SyncOperation[] {
  const stamp = (context.now ?? new Date()).toISOString();
  const ops: SyncOperation[] = [];
  for (const row of rows) {
    if (!row.draft) continue;
    if (row.status === "error") continue;
    if (row.status === "duplicate" && !includeDuplicates) continue;
    const draft = row.draft;
    const id = importId(draft);
    const unitId = `${id}-u`;
    const product: ProductInput = {
      id,
      name: draft.name,
      category: draft.category,
      barcode: draft.barcode,
      baseUnitName: draft.unit,
      lowStockThreshold: draft.threshold,
      units: [{ id: unitId, name: draft.unit, factor: 1, salePrice: draft.salePrice }],
      updatedAt: stamp,
      archived: false,
      updatedBy: { id: context.sellerId, name: context.sellerName },
    };
    ops.push({ id: `${id}-p`, type: "product.upsert", payload: product, createdAt: stamp, deviceId: context.deviceId });
    if (draft.quantity) {
      const entry: StockEntryInput = {
        id: `${id}-e`,
        createdAt: stamp,
        businessDate: context.businessDate,
        productId: id,
        productName: draft.name,
        supplierName: INITIAL_SUPPLIER,
        unitId,
        unitName: draft.unit,
        factor: 1,
        quantity: draft.quantity,
        purchaseCost: draft.purchaseCost,
        expiryDate: null,
        sellerId: context.sellerId,
        sellerName: context.sellerName,
      };
      ops.push({ id: `${id}-e`, type: "stock.entry", payload: entry, createdAt: stamp, deviceId: context.deviceId });
    }
  }
  return ops;
}

/** CSV template: ";" separator and a BOM so Excel in French opens it with the accents right. */
export function templateCsv(): string {
  const lines = [
    TEMPLATE_HEADERS.join(";"),
    "Eau minérale 1,5 L;Boissons;400;bouteille;12;6001234567890;48;250",
    "Sucre en poudre;Épicerie;1300;kg;5;;20;",
  ];
  return `﻿${lines.join("\r\n")}\r\n`;
}
