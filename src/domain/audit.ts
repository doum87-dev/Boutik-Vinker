import { formatDateTimeFr } from "./dates";
import { formatFcfa } from "./money";
import { compareOps } from "./reduce";
import { reasonLabel, type DayClosing, type ProductInput, type Sale, type StockAdjustment, type StockCostInput, type StockEntry, type SyncOperation } from "./types";
import { formatQtyUnit } from "./units";

export type AuditKind = "price" | "catalog" | "entry" | "cost" | "adjustment" | "closing" | "void" | "discount";

export interface AuditRow {
  id: string;
  at: string;
  kind: AuditKind;
  productName: string;
  /** Empty when the operation did not record who did it (older data). */
  sellerName: string;
  summary: string;
}

export const AUDIT_KINDS: { id: AuditKind; label: string }[] = [
  { id: "price", label: "Prix de vente" },
  { id: "catalog", label: "Catalogue" },
  { id: "entry", label: "Entrées" },
  { id: "cost", label: "Prix d'achat" },
  { id: "adjustment", label: "Sorties et ajustements" },
  { id: "closing", label: "Pointages" },
  { id: "void", label: "Annulations" },
  { id: "discount", label: "Remises" },
];

/** Price and catalogue changes, found by comparing each version of a product with the one before. */
export function productChanges(ops: SyncOperation[]): AuditRow[] {
  const rows: AuditRow[] = [];
  const previous = new Map<string, ProductInput>();
  for (const op of [...ops].filter((item) => item.type === "product.upsert").sort(compareOps)) {
    const next = op.payload as ProductInput;
    if (!next?.id) continue;
    const before = previous.get(next.id);
    previous.set(next.id, next);
    if (!before) continue;
    const who = next.updatedBy?.name ?? "";
    const row = (suffix: string, kind: AuditKind, summary: string): AuditRow => ({ id: `${op.id}:${suffix}`, at: op.createdAt, kind, productName: next.name, sellerName: who, summary });

    for (const unit of next.units) {
      const old = before.units.find((item) => item.id === unit.id);
      if (!old) rows.push(row(`add-${unit.id}`, "price", `Unité ajoutée : ${unit.name} à ${formatFcfa(unit.salePrice)}`));
      else if (old.salePrice !== unit.salePrice) rows.push(row(`price-${unit.id}`, "price", `Prix ${unit.name} : ${formatFcfa(old.salePrice)} → ${formatFcfa(unit.salePrice)}`));
    }
    for (const old of before.units) if (!next.units.some((unit) => unit.id === old.id)) rows.push(row(`del-${old.id}`, "price", `Unité retirée : ${old.name}`));
    if (before.name !== next.name) rows.push(row("name", "catalog", `Renommé : « ${before.name} » → « ${next.name} »`));
    if (before.archived !== next.archived) rows.push(row("archived", "catalog", next.archived ? "Retiré du catalogue" : "Remis au catalogue"));
  }
  return rows;
}

function productList(sale: Sale): string {
  const names = sale.lines.map((line) => line.productName);
  return names.length > 3 ? `${names.slice(0, 3).join(", ")}…` : names.join(", ");
}

/** Cancelled sales and discounts: who did it, when, why. `sales` must include the cancelled ones. */
export function saleControls(sales: Sale[]): AuditRow[] {
  const rows: AuditRow[] = [];
  for (const sale of sales) {
    if (sale.voided) {
      rows.push({
        id: `void:${sale.voided.id}`,
        at: sale.voided.at,
        kind: "void",
        productName: productList(sale),
        sellerName: sale.voided.byName,
        summary: `Vente annulée : ${formatFcfa(sale.total)} (${sale.sellerName}, ${formatDateTimeFr(sale.createdAt)}) · motif : ${sale.voided.reason} · ${sale.voided.restock ? "produits remis en stock" : "produits non remis en stock"}`,
      });
    }
    if (sale.discount) {
      rows.push({
        id: `discount:${sale.id}`,
        at: sale.createdAt,
        kind: "discount",
        productName: productList(sale),
        sellerName: sale.discountByName ?? "",
        summary: `Remise de ${formatFcfa(sale.discount)} sur un ticket de ${formatFcfa(sale.grossTotal)} · motif : ${sale.discountReason ?? ""}${sale.voided ? " · vente annulée depuis" : ""}`,
      });
    }
  }
  return rows;
}

export function buildAudit(input: { ops: SyncOperation[]; entries: StockEntry[]; adjustments: StockAdjustment[]; closings: DayClosing[]; sales?: Sale[] }): AuditRow[] {
  const rows: AuditRow[] = [...productChanges(input.ops), ...saleControls(input.sales ?? [])];
  const entryName = new Map(input.entries.map((entry) => [entry.id, entry.productName]));

  for (const entry of input.entries) {
    rows.push({
      id: `entry:${entry.id}`,
      at: entry.createdAt,
      kind: "entry",
      productName: entry.productName,
      sellerName: entry.sellerName,
      summary: `Entrée de ${formatQtyUnit(entry.quantity, entry.unitName)} · ${entry.supplierName} · ${entry.purchaseCost === null ? "prix d'achat manquant" : `${formatFcfa(entry.purchaseCost)} / ${entry.unitName}`}`,
    });
  }
  for (const op of input.ops) {
    if (op.type !== "stock.cost") continue;
    const cost = op.payload as StockCostInput;
    rows.push({
      id: `cost:${op.id}`,
      at: op.createdAt,
      kind: "cost",
      productName: entryName.get(cost.entryId) ?? "",
      sellerName: cost.sellerName ?? "",
      summary: `Prix d'achat renseigné : ${formatFcfa(cost.purchaseCost)}`,
    });
  }
  for (const adjustment of input.adjustments) {
    const sign = adjustment.baseDelta > 0 ? "+" : "−";
    rows.push({
      id: `adjustment:${adjustment.id}`,
      at: adjustment.createdAt,
      kind: "adjustment",
      productName: adjustment.productName,
      sellerName: adjustment.sellerName,
      summary: `${reasonLabel(adjustment.reason)} : ${sign}${formatQtyUnit(Math.abs(adjustment.baseDelta), adjustment.unitName)}${adjustment.note ? ` · ${adjustment.note}` : ""}`,
    });
  }
  for (const closing of input.closings) {
    rows.push({
      id: `closing:${closing.id}`,
      at: closing.createdAt,
      kind: "closing",
      productName: "",
      sellerName: closing.sellerName,
      summary: `Pointage du ${closing.date.split("-").reverse().join("/")}`,
    });
  }
  return rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
}
