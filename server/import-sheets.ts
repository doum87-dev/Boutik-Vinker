import { existsSync } from "node:fs";
import pg from "pg";
import { ensureSchema, pushOperations, type StoredOperation } from "./journal.ts";

/**
 * One-off copy of the Google Sheets journal into Postgres.
 * Usage: node server/import-sheets.ts "https://script.google.com/macros/s/…/exec"
 *
 * Original seq numbers are kept, so caisses that already synced with Sheets
 * keep a valid cursor and do not download everything twice.
 * Safe to run again: operations already present are skipped.
 */

const envFile = new URL("./.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const scriptUrl = process.argv[2];
if (!scriptUrl) throw new Error('Usage : node server/import-sheets.ts "https://script.google.com/macros/s/…/exec"');
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL manquant (server/.env).");

const response = await fetch(scriptUrl, {
  method: "POST",
  headers: { "Content-Type": "text/plain;charset=utf-8" },
  body: JSON.stringify({ action: "pull", sinceSeq: 0 }),
  redirect: "follow",
});
const data = (await response.json()) as { ok?: boolean; error?: string; operations?: StoredOperation[] };
if (!response.ok || data.ok === false || !data.operations) throw new Error(data.error || `Réponse inattendue du script (${response.status}).`);

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  await ensureSchema(pool);
  const seqs = new Map(data.operations.map((op) => [op.id, op.seq]));
  const results = await pushOperations(pool, data.operations, seqs);
  const applied = results.filter((item) => item.status === "applied").length;
  console.log(`${data.operations.length} opérations lues dans Google Sheets : ${applied} importées, ${results.length - applied} déjà présentes.`);
} finally {
  await pool.end();
}
