import { existsSync } from "node:fs";
import pg from "pg";
import { DEFAULT_SHOP } from "./shops.ts";
import { createInvite, ensureAuthSchema, type DeviceRole } from "./auth.ts";

/**
 * Prints a one-time invitation code (valid 10 minutes), created from the server console.
 * Used to enrol an owner device: npm run server:invite -- owner [identifiant-boutique]
 * (sans identifiant : la boutique principale ; npm run server:shop liste les boutiques).
 * Later devices are invited from the app (Réglages > Appareils).
 */

const envFile = new URL("./.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL manquant (server/.env).");

const role: DeviceRole = process.argv[2] === "till" ? "till" : "owner";
const shopId = process.argv[3] || DEFAULT_SHOP;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
await ensureAuthSchema(pool);
const { code, expiresAt } = await createInvite(pool, role, "console", shopId);
console.log(`Invitation ${role === "owner" ? "gérant" : "caisse"} : ${code}`);
console.log(`Valable jusqu'à ${new Date(expiresAt).toLocaleTimeString("fr-FR")} (une seule utilisation).`);
await pool.end();
