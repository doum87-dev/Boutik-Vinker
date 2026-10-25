import { existsSync } from "node:fs";
import pg from "pg";
import { hashPin } from "../src/domain/pin.ts";
import { pushOperations } from "./journal.ts";

/**
 * One-off: replaces every clear-text PIN in the journal with a salted hash.
 * Writes a fresh seller.upsert per seller, then strips the old clear values.
 * Run once: npm run server:hash-pins
 */

const envFile = new URL("./.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL manquant (server/.env).");

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const rows = await pool.query<{ payload: Record<string, unknown> }>(
  "SELECT DISTINCT ON (payload->>'id') payload FROM operations WHERE type = 'seller.upsert' ORDER BY payload->>'id', created_at DESC, seq DESC",
);
const now = new Date().toISOString();
let upgraded = 0;
for (const { payload } of rows.rows) {
  if (typeof payload.pin !== "string" || !/^\d{4}$/.test(payload.pin)) continue;
  const next = { ...payload, pin: await hashPin(payload.pin), updatedAt: now };
  await pushOperations(pool, [{ id: `hash-pin-${String(payload.id)}-${Date.now()}`, type: "seller.upsert", payload: next, createdAt: now, deviceId: "migration" }]);
  upgraded++;
}
const stripped = await pool.query("UPDATE operations SET payload = payload - 'pin' WHERE type = 'seller.upsert' AND payload->>'pin' ~ '^[0-9]{4}$'");
console.log(`${upgraded} vendeur(s) migré(s), ${stripped.rowCount} ancien(s) code(s) en clair effacé(s).`);
await pool.end();
