import type pg from "pg";
import { reasonLabel } from "../src/domain/types.ts";

/** The operations an administrator wants to see across shops: money or stock that leaves, and what an owner changes in the books. */
export type SensitiveKind = "void" | "discount" | "stock" | "ledger";

export interface SensitiveEvent {
  id: string;
  at: string;
  shopId: string;
  shopName: string;
  kind: SensitiveKind;
  who: string;
  summary: string;
  /** In francs, when the event has one. */
  amount: number | null;
}

export interface SensitiveRow {
  id: string;
  type: string;
  payload: unknown;
  created_at: string;
  shop_id: string;
}

const text = (value: unknown, max = 160): string => (typeof value === "string" ? value.trim().slice(0, max) : "");
const whole = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null);

const LEDGER_LABEL: Record<string, string> = { expense: "Dépense", capital: "Fonds injecté", loan: "Prêt reçu", loan_payment: "Remboursement de prêt" };

/** The total of a sale as the app computes it: lines at their unit price, minus the ticket discount. */
export function saleTotal(payload: unknown): number | null {
  const sale = payload as { lines?: { quantity?: unknown; unitPrice?: unknown }[]; discount?: unknown } | null;
  if (!sale || !Array.isArray(sale.lines)) return null;
  let total = 0;
  for (const line of sale.lines) {
    if (typeof line?.quantity !== "number" || typeof line?.unitPrice !== "number") return null;
    total += Math.round(line.quantity * line.unitPrice);
  }
  return total - (whole(sale.discount) ?? 0);
}

/** One readable event from a stored operation, or null when it is not one we show. */
export function describeEvent(row: SensitiveRow, shopName: string, saleTotals: Map<string, number | null>): SensitiveEvent | null {
  const p = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
  const base = { id: row.id, at: new Date(row.created_at).toISOString(), shopId: row.shop_id, shopName };
  switch (row.type) {
    case "sale.void": {
      const total = saleTotals.get(text(p.saleId)) ?? null;
      return { ...base, kind: "void", who: text(p.sellerName), amount: total, summary: `Vente annulée · motif : ${text(p.reason) || "non indiqué"} · ${p.restock ? "remise en stock" : "non remise en stock"}` };
    }
    case "sale.create": {
      const discount = whole(p.discount);
      if (!discount || discount <= 0) return null;
      const gross = whole(p.grossTotal) ?? saleTotal({ lines: p.lines });
      return { ...base, kind: "discount", who: text(p.discountByName) || text(p.sellerName), amount: discount, summary: `Remise${gross ? ` sur un ticket de ${gross.toLocaleString("fr-FR")} F` : ""} · motif : ${text(p.discountReason) || "non indiqué"}` };
    }
    case "stock.adjustment": {
      const delta = typeof p.baseDelta === "number" ? p.baseDelta : 0;
      if (!(delta < 0)) return null;
      return { ...base, kind: "stock", who: text(p.sellerName), amount: null, summary: `Sortie de stock : ${Math.abs(typeof p.quantity === "number" ? p.quantity : delta)} ${text(p.unitName, 40)} ${text(p.productName, 80)} · ${reasonLabel(text(p.reason, 40))}${text(p.note) ? ` · ${text(p.note)}` : ""}`.replace(/ {2,}/g, " ") };
    }
    case "ledger.create": {
      const kind = text(p.kind, 20);
      const detail = [kind === "expense" ? text(p.category, 60) : "", text(p.party, 80), text(p.label, 100)].filter(Boolean).join(" · ");
      return { ...base, kind: "ledger", who: text(p.sellerName), amount: whole(p.amount), summary: `${LEDGER_LABEL[kind] ?? "Ligne de dépenses"}${detail ? ` · ${detail}` : ""}` };
    }
    case "ledger.void":
      return { ...base, kind: "ledger", who: text(p.sellerName), amount: null, summary: `Ligne de dépenses annulée · motif : ${text(p.reason) || "non indiqué"}` };
    default:
      return null;
  }
}

/** The latest sensitive events, newest first, for one shop or all of them. */
export async function sensitiveEvents(pool: pg.Pool, shopId: string | null, limit = 300): Promise<SensitiveEvent[]> {
  const rows = await pool.query<SensitiveRow>(
    `SELECT id, type, payload, created_at, shop_id FROM operations
     WHERE ($1::text IS NULL OR shop_id = $1)
       AND (type IN ('sale.void', 'ledger.create', 'ledger.void')
         OR (type = 'sale.create' AND CASE WHEN jsonb_typeof(payload->'discount') = 'number' THEN (payload->>'discount')::numeric ELSE 0 END > 0)
         OR (type = 'stock.adjustment' AND CASE WHEN jsonb_typeof(payload->'baseDelta') = 'number' THEN (payload->>'baseDelta')::numeric ELSE 0 END < 0))
     ORDER BY created_at DESC, id DESC LIMIT $2`,
    [shopId, Math.min(Math.max(Math.floor(limit), 1), 1000)],
  );
  const names = new Map((await pool.query<{ id: string; name: string }>("SELECT id, name FROM shops")).rows.map((row) => [row.id, row.name]));
  // A cancellation says which sale, not how much: the amount comes from the sale itself.
  const ids = [...new Set(rows.rows.filter((row) => row.type === "sale.void").map((row) => text((row.payload as { saleId?: unknown })?.saleId)).filter(Boolean))];
  const totals = new Map<string, number | null>();
  if (ids.length) {
    const sales = await pool.query<{ payload: unknown }>("SELECT payload FROM operations WHERE type = 'sale.create' AND payload->>'id' = ANY($1::text[])", [ids]);
    for (const sale of sales.rows) totals.set(text((sale.payload as { id?: unknown })?.id), saleTotal(sale.payload));
  }
  return rows.rows.map((row) => describeEvent(row, names.get(row.shop_id) ?? "", totals)).filter((event): event is SensitiveEvent => event !== null);
}
