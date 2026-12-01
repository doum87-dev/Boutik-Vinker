import type { StoredOperation } from "./journal.ts";

/**
 * What a till (a "caisse" device) is allowed to read from the shared log.
 *
 * Every device receives the log and keeps it in the browser, so anything sent to a till can be read there by
 * whoever holds it. A till needs quantities, prices and its sellers' codes to sell, not what the shop pays:
 *  - `stock.cost` (a purchase price filled in later) is not sent at all;
 *  - the shop's expenses, funds and loans (`ledger.*`) are not sent at all;
 *  - a `stock.entry` is sent without its purchase price;
 *  - the owners' PIN verifiers are not sent: an owner does not sign in on a till;
 *  - a seller's PIN verifier is sent only when it is a salted hash. A legacy clear-text code would hand the
 *    code itself to every till, so it is withheld until an owner device upgrades it.
 * A seller's own verifier is still needed on the till to sign in offline; that is why codes are salted,
 * slow to hash and six digits long.
 *
 * Returns null for an operation that must not be sent.
 */
export function redactForTill(op: StoredOperation): StoredOperation | null {
  if (op.type === "stock.cost" || op.type === "ledger.create" || op.type === "ledger.void") return null;
  const payload = op.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return op;
  const record = payload as Record<string, unknown>;

  if (op.type === "stock.entry" && record.purchaseCost !== undefined && record.purchaseCost !== null) {
    return { ...op, payload: { ...record, purchaseCost: null } };
  }
  if (op.type === "seller.upsert") {
    const pin = typeof record.pin === "string" ? record.pin : "";
    const hashed = pin.startsWith("pbkdf2$");
    if (record.role !== "owner" && hashed) return op;
    return { ...op, payload: { ...record, pin: "" } };
  }
  return op;
}

export function redactAll(ops: StoredOperation[]): StoredOperation[] {
  const kept: StoredOperation[] = [];
  for (const op of ops) {
    const safe = redactForTill(op);
    if (safe) kept.push(safe);
  }
  return kept;
}
