import { createHash, randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";

/**
 * Device authentication. No secret lives in a link for long:
 * an owner (or the server console) creates a one-time invitation code,
 * the new device swaps it for its own key, and the key can be revoked.
 * Only a hash of each key and each code is stored.
 */

export type DeviceRole = "owner" | "till";

export const INVITE_TTL_MS = 10 * 60 * 1000;

export const AUTH_SCHEMA = `
CREATE TABLE IF NOT EXISTS devices (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  role       text NOT NULL CHECK (role IN ('owner', 'till')),
  key_hash   text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz,
  revoked_at timestamptz
);
CREATE TABLE IF NOT EXISTS invites (
  code_hash  text PRIMARY KEY,
  role       text NOT NULL CHECK (role IN ('owner', 'till')),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_by text
);
`;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols, no 0/O/1/I

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function newDeviceKey(): string {
  return randomBytes(32).toString("base64url");
}

export function newInviteCode(): string {
  const bytes = randomBytes(12);
  let code = "";
  for (const byte of bytes) code += ALPHABET[byte & 31];
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;
}

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** What a device may push. A till sells; only an owner device changes the shop. */
const TILL_TYPES = new Set(["sale.create", "repayment.create", "customer.upsert"]);

export function canPush(role: DeviceRole, type: string): boolean {
  return role === "owner" || TILL_TYPES.has(type);
}

export interface Device {
  id: string;
  name: string;
  role: DeviceRole;
}

export async function ensureAuthSchema(pool: pg.Pool): Promise<void> {
  await pool.query(AUTH_SCHEMA);
}

export async function createInvite(pool: pg.Pool, role: DeviceRole, createdBy: string): Promise<{ code: string; expiresAt: string }> {
  const code = newInviteCode();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
  await pool.query("INSERT INTO invites (code_hash, role, expires_at, created_by) VALUES ($1, $2, $3, $4)", [
    hashSecret(normalizeCode(code)),
    role,
    expiresAt,
    createdBy,
  ]);
  return { code, expiresAt: expiresAt.toISOString() };
}

/** Swaps a valid, unused code for a new device key. The code is spent atomically. */
export async function enrollDevice(pool: pg.Pool, rawCode: string, name: string): Promise<{ deviceId: string; key: string; role: DeviceRole } | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const spent = await client.query<{ role: DeviceRole }>(
      "UPDATE invites SET used_at = now() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING role",
      [hashSecret(normalizeCode(rawCode))],
    );
    const role = spent.rows[0]?.role;
    if (!role) {
      await client.query("ROLLBACK");
      return null;
    }
    const key = newDeviceKey();
    const deviceId = randomUUID();
    await client.query("INSERT INTO devices (id, name, role, key_hash) VALUES ($1, $2, $3, $4)", [
      deviceId,
      name.trim().slice(0, 60) || "Appareil",
      role,
      hashSecret(key),
    ]);
    await client.query("COMMIT");
    return { deviceId, key, role };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function authenticate(pool: pg.Pool, key: unknown): Promise<Device | null> {
  if (typeof key !== "string" || key.length < 20 || key.length > 200) return null;
  const found = await pool.query<Device>(
    "UPDATE devices SET last_seen = now() WHERE key_hash = $1 AND revoked_at IS NULL RETURNING id, name, role",
    [hashSecret(key)],
  );
  return found.rows[0] ?? null;
}

export async function listDevices(pool: pg.Pool): Promise<Array<Device & { createdAt: string; lastSeen: string | null; revoked: boolean }>> {
  const rows = await pool.query<{ id: string; name: string; role: DeviceRole; created_at: Date; last_seen: Date | null; revoked_at: Date | null }>(
    "SELECT id, name, role, created_at, last_seen, revoked_at FROM devices ORDER BY created_at",
  );
  return rows.rows.map((row) => ({
    id: row.id,
    name: row.name,
    role: row.role,
    createdAt: row.created_at.toISOString(),
    lastSeen: row.last_seen ? row.last_seen.toISOString() : null,
    revoked: Boolean(row.revoked_at),
  }));
}

export async function revokeDevice(pool: pg.Pool, id: string): Promise<boolean> {
  const done = await pool.query("UPDATE devices SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [id]);
  return (done.rowCount ?? 0) > 0;
}

/** Counts failures per key inside a sliding window, to slow down guessing. */
export class FailureLimiter {
  private readonly fails = new Map<string, number[]>();

  private readonly max: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(max: number, windowMs: number, now: () => number = Date.now) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    const list = (this.fails.get(key) ?? []).filter((time) => time > cutoff);
    if (list.length) this.fails.set(key, list);
    else this.fails.delete(key);
    return list;
  }

  blocked(key: string): boolean {
    return this.recent(key).length >= this.max;
  }

  fail(key: string): void {
    this.fails.set(key, [...this.recent(key), this.now()]);
  }
}
