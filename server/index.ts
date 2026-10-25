import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import pg from "pg";
import { ensureSchema, pullOperations, pushOperations } from "./journal.ts";

/**
 * Boutik-Vinker sync server: the caisses POST to /sync/<SYNC_TOKEN>.
 * The token in the address is the only secret.
 * The client sends JSON as text/plain, so browsers do not send a CORS preflight.
 */

const envFile = new URL("./.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const DATABASE_URL = process.env.DATABASE_URL;
const SYNC_TOKEN = process.env.SYNC_TOKEN ?? "";
const PORT = Number(process.env.PORT) || 8787;
const MAX_BODY = 5 * 1024 * 1024;

if (!DATABASE_URL) throw new Error("DATABASE_URL manquant (server/.env).");
if (SYNC_TOKEN.length < 24) throw new Error("SYNC_TOKEN manquant ou trop court (24 caractères minimum, server/.env).");

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 5 });
await ensureSchema(pool);

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function tokenMatches(candidate: string): boolean {
  const a = Buffer.from(candidate);
  const b = Buffer.from(SYNC_TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error("Requête trop grosse.");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (req.method === "OPTIONS") return send(res, 204, null);
  if (req.method === "GET" && path === "/") return send(res, 200, { ok: true, service: "boutik-vinker", version: 2 });

  const match = /^\/sync\/([^/]+)$/.exec(path);
  if (!match || !tokenMatches(decodeURIComponent(match[1]))) return send(res, 404, { ok: false, error: "Adresse de synchronisation inconnue." });
  if (req.method !== "POST") return send(res, 405, { ok: false, error: "Méthode non permise." });

  try {
    const body = JSON.parse(await readBody(req)) as { action?: string; operations?: unknown; sinceSeq?: unknown };
    if (body.action === "push") {
      const operations = Array.isArray(body.operations) ? body.operations : [];
      return send(res, 200, { ok: true, results: await pushOperations(pool, operations) });
    }
    if (body.action === "pull") {
      return send(res, 200, { ok: true, ...(await pullOperations(pool, Number(body.sinceSeq) || 0)) });
    }
    return send(res, 400, { ok: false, error: "Action inconnue." });
  } catch (error) {
    console.error(error);
    return send(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

server.listen(PORT, () => {
  console.log(`Boutik-Vinker sync : http://localhost:${PORT}/sync/<SYNC_TOKEN>`);
});
