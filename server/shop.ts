import { existsSync } from "node:fs";
import pg from "pg";
import { createInvite, ensureAuthSchema } from "./auth.ts";
import { ensureSchema } from "./journal.ts";
import { createShop, listShops } from "./shops.ts";

/**
 * Creates a new, isolated shop and prints a one-time owner invitation (valid 10 minutes):
 *   npm run server:shop -- "Supérette Akwaba"
 * Without a name, lists the shops. Each shop only ever sees its own data.
 */

const envFile = new URL("./.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL manquant (server/.env).");

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
await ensureSchema(pool);
await ensureAuthSchema(pool);
const name = process.argv.slice(2).join(" ").trim();
if (!name) {
  for (const shop of await listShops(pool)) console.log(`${shop.id}  ${shop.name}`);
} else {
  const shop = await createShop(pool, name);
  const { code, expiresAt } = await createInvite(pool, "owner", "console", shop.id);
  console.log(`Boutique créée : ${shop.name} (${shop.id})`);
  console.log(`Invitation gérant : ${code}`);
  console.log(`Valable jusqu'à ${new Date(expiresAt).toLocaleTimeString("fr-FR")} (une seule utilisation).`);
}
await pool.end();
