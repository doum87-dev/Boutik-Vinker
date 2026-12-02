import type pg from "pg";
import { normalizePermissions } from "../src/domain/permissions.ts";
import { DEFAULT_SHOP } from "./shops.ts";

/**
 * Same contract as src/sync/backend.ts: push is idempotent on operation id,
 * pull returns every operation with seq > sinceSeq.
 *
 * Seq is allocated under a transaction-scoped advisory lock, so seqs are
 * committed in increasing order and a reader never skips one that commits late.
 */

const LOCK_KEY = 4_247_001;

export interface IncomingOperation {
  id: string;
  type: string;
  payload: unknown;
  createdAt: string;
  deviceId?: string;
}

export interface StoredOperation {
  id: string;
  seq: number;
  type: string;
  payload: unknown;
  createdAt: string;
  deviceId: string;
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS operations (
  seq         bigint PRIMARY KEY,
  id          text NOT NULL UNIQUE,
  type        text NOT NULL,
  payload     jsonb,
  created_at  text NOT NULL,
  device_id   text NOT NULL DEFAULT '',
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS operations_type_idx ON operations (type);
ALTER TABLE operations ADD COLUMN IF NOT EXISTS shop_id text NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS operations_shop_idx ON operations (shop_id, seq);
`;

export async function ensureSchema(pool: pg.Pool): Promise<void> {
  await pool.query(SCHEMA);
}

function compareOps(a: IncomingOperation, b: IncomingOperation): number {
  if (a.createdAt < b.createdAt) return -1;
  if (a.createdAt > b.createdAt) return 1;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

type SellerRoles = Map<string, string>;

/**
 * A shop may have several owners (only an owner device can push seller changes),
 * but it never loses its last one: demoting the only owner is refused.
 */
export function acceptsOperation(roles: SellerRoles, op: IncomingOperation): boolean {
  if (op.type !== "seller.upsert") return true;
  const seller = op.payload as { id?: unknown; role?: unknown } | null;
  if (!seller || typeof seller.id !== "string") return false;
  const role = seller.role === "owner" ? "owner" : "seller";
  if (role === "owner" || roles.get(seller.id) !== "owner") return true;
  return [...roles.entries()].some(([id, other]) => id !== seller.id && other === "owner");
}

/** `seqs` lets the Sheets import keep the original numbering so device cursors stay valid. */
export async function pushOperations(
  pool: pg.Pool,
  incoming: IncomingOperation[],
  seqs?: Map<string, number>,
  /** Per-device rule: operations it returns false for are rejected. */
  policy?: (op: IncomingOperation) => boolean,
  shopId: string = DEFAULT_SHOP,
  /** True for what a device pushes: the rights the administrator took away from an owner are kept as stored, never taken from the device. */
  keepPermissions: boolean = false,
): Promise<Array<{ id: string; status: "applied" | "duplicate" | "rejected"; seq: number }>> {
  for (const op of incoming) {
    if (!op || !op.id || !op.type || !op.createdAt) throw new Error("Opération incomplète.");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
    const max = await client.query<{ max: string | null }>("SELECT max(seq) AS max FROM operations");
    let maxSeq = Number(max.rows[0]?.max ?? 0);
    const results: Array<{ id: string; status: "applied" | "duplicate" | "rejected"; seq: number }> = [];
    const roles: SellerRoles = new Map();
    if (!seqs) {
      const known = await client.query<{ id: string | null; role: string | null }>(
        "SELECT payload->>'id' AS id, payload->>'role' AS role FROM operations WHERE type = 'seller.upsert' AND shop_id = $1 ORDER BY seq",
        [shopId],
      );
      for (const row of known.rows) if (row.id) roles.set(row.id, row.role === "owner" ? "owner" : "seller");
    }
    for (let op of [...incoming].sort(compareOps)) {
      const existing = await client.query<{ seq: string }>("SELECT seq FROM operations WHERE id = $1", [String(op.id)]);
      if (existing.rows[0]) {
        results.push({ id: op.id, status: "duplicate", seq: Number(existing.rows[0].seq) });
        continue;
      }
      if ((policy && !policy(op)) || (!seqs && !acceptsOperation(roles, op))) {
        results.push({ id: op.id, status: "rejected", seq: 0 });
        continue;
      }
      if (op.type === "seller.upsert" && keepPermissions && op.payload && typeof op.payload === "object") {
        const payload = { ...(op.payload as Record<string, unknown>) };
        const latest = await client.query<{ permissions: unknown }>(
          "SELECT payload->'permissions' AS permissions FROM operations WHERE type = 'seller.upsert' AND shop_id = $1 AND payload->>'id' = $2 ORDER BY created_at DESC, id DESC LIMIT 1",
          [shopId, String(payload.id ?? "")],
        );
        const kept = normalizePermissions(latest.rows[0]?.permissions);
        if (kept) payload.permissions = kept;
        else delete payload.permissions;
        op = { ...op, payload };
      }
      if (op.type === "seller.upsert") {
        const seller = op.payload as { id: string; role?: unknown };
        roles.set(seller.id, seller.role === "owner" ? "owner" : "seller");
      }
      const seq = seqs?.get(op.id) ?? maxSeq + 1;
      if (seq > maxSeq) maxSeq = seq;
      await client.query(
        "INSERT INTO operations (seq, id, type, payload, created_at, device_id, shop_id) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [seq, String(op.id), String(op.type), JSON.stringify(op.payload ?? null), String(op.createdAt), String(op.deviceId ?? ""), shopId],
      );
      results.push({ id: op.id, status: "applied", seq });
    }
    await client.query("COMMIT");
    return results;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Operations per pull. A new device catches up over several calls instead of one huge answer. */
export const PULL_LIMIT = 500;
const PULL_LIMIT_MAX = 2000;

export interface PullPage {
  operations: StoredOperation[];
  /** Where the device's cursor goes next: the last operation of this page, or the end of the log when nothing is left. */
  lastSeq: number;
  /** True when more operations follow `lastSeq`: the device asks again straight away. */
  hasMore: boolean;
}

export async function pullOperations(
  pool: pg.Pool,
  sinceSeq: number,
  shopId: string = DEFAULT_SHOP,
  /** Lets the caller withhold what a device may not read (see redact.ts). Dropping an operation does not move the cursor. */
  redact?: (ops: StoredOperation[]) => StoredOperation[],
  limit: number = PULL_LIMIT,
): Promise<PullPage> {
  const cap = Math.min(PULL_LIMIT_MAX, Math.max(1, Math.floor(Number(limit)) || PULL_LIMIT));
  const client = await pool.connect();
  try {
    // One snapshot for both queries, so lastSeq matches the rows returned.
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const rows = await client.query<{ id: string; seq: string; type: string; payload: unknown; created_at: string; device_id: string }>(
      "SELECT id, seq, type, payload, created_at, device_id FROM operations WHERE shop_id = $2 AND seq > $1 ORDER BY seq LIMIT $3",
      [sinceSeq, shopId, cap],
    );
    const last = await client.query<{ max: string | null }>("SELECT max(seq) AS max FROM operations WHERE shop_id = $1", [shopId]);
    await client.query("COMMIT");
    const operations = rows.rows.map((row) => ({
      id: row.id,
      seq: Number(row.seq),
      type: row.type,
      payload: row.payload,
      createdAt: row.created_at,
      deviceId: row.device_id,
    }));
    const end = Number(last.rows[0]?.max ?? 0);
    // The cursor follows the rows read, not the ones kept after redaction: a page of withheld operations still moves on.
    const lastRead = operations.length ? operations[operations.length - 1].seq : 0;
    const hasMore = operations.length === cap && lastRead < end;
    return { operations: redact ? redact(operations) : operations, lastSeq: hasMore ? lastRead : end, hasMore };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
