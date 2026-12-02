import { randomUUID } from "node:crypto";
import type pg from "pg";
import { AdminError } from "./errors.ts";

/**
 * A shop is an isolated space: its devices, invitations and journal never mix with another's.
 * Data created before shops existed belongs to the "default" shop.
 */
export const DEFAULT_SHOP = "default";

export const SHOPS_SCHEMA = `
CREATE TABLE IF NOT EXISTS shops (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO shops (id, name) VALUES ('default', 'Boutique principale') ON CONFLICT DO NOTHING;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS suspended_at timestamptz;
CREATE TABLE IF NOT EXISTS admin_audit (
  id        bigserial PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now(),
  action    text NOT NULL,
  shop_id   text,
  shop_name text,
  detail    text
);
CREATE TABLE IF NOT EXISTS admin_logins (
  id  bigserial PRIMARY KEY,
  at  timestamptz NOT NULL DEFAULT now(),
  ip  text NOT NULL,
  ok  boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_logins_at ON admin_logins (at DESC);
CREATE TABLE IF NOT EXISTS alert_state (
  key           text PRIMARY KEY,
  shop_id       text,
  shop_name     text,
  text          text,
  first_seen    timestamptz NOT NULL DEFAULT now(),
  last_notified timestamptz,
  resolved_at   timestamptz
);
`;

export interface Shop {
  id: string;
  name: string;
  createdAt: string;
}

export async function createShop(pool: pg.Pool, name: string): Promise<Shop> {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new AdminError("Indiquez le nom de la boutique.");
  const id = randomUUID();
  const row = await pool.query<{ created_at: Date }>("INSERT INTO shops (id, name) VALUES ($1, $2) RETURNING created_at", [id, clean]);
  return { id, name: clean, createdAt: row.rows[0].created_at.toISOString() };
}

export async function listShops(pool: pg.Pool): Promise<Shop[]> {
  const rows = await pool.query<{ id: string; name: string; created_at: Date }>("SELECT id, name, created_at FROM shops ORDER BY created_at");
  return rows.rows.map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at.toISOString() }));
}
