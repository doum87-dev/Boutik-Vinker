import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import pg from "pg";
import { authenticate, canPush, createInvite, type Device, enrollDevice, ensureAuthSchema, FailureLimiter, listDevices, revokeDevice } from "./auth.ts";
import { adminAction, checkAdminKey, recentAdminFailures, recordAdminLogin } from "./admin.ts";
import { configuredChannels, sendAll } from "./notify.ts";
import { overview } from "./admin.ts";
import { startAlertScheduler } from "./alertsJob.ts";
import { startBackupScheduler } from "./backupJob.ts";
import { AdminError } from "./errors.ts";
import { recordError, recordRequest } from "./metrics.ts";
import type { AlertLike } from "./notify.ts";
import { publicUrls } from "./publicUrls.ts";
import { ensureSchema, pullOperations, pushOperations } from "./journal.ts";
import { adminCsp } from "./csp.ts";
import { redactAll } from "./redact.ts";

/**
 * Boutik-Vinker sync server. Every request is a POST with a JSON body sent as
 * text/plain (no CORS preflight). Devices prove themselves with their own key;
 * a new device first swaps a one-time invitation code for a key (POST /enroll).
 *   /enroll   { code, name }                  -> { key, role }
 *   /sync     { key, action: push|pull, … }   -> journal
 *   /invite   { key, role }                   -> one-time code (owner device)
 *   /devices  { key, action: list|revoke, id } (owner device)
 */

const envFile = new URL("./.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const DATABASE_URL = process.env.DATABASE_URL;
const PORT = Number(process.env.PORT) || 8787;
const ADMIN_KEY = process.env.ADMIN_KEY;
const adminPage = readFileSync(new URL("./admin.html", import.meta.url), "utf8");
const ADMIN_CSP = adminCsp(adminPage);
const MAX_BODY = 5 * 1024 * 1024;

if (!DATABASE_URL) throw new Error("DATABASE_URL manquant (server/.env).");

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 5 });
await ensureSchema(pool);
await ensureAuthSchema(pool);

// Guessing a code or a key is slowed down per address and, more loosely, overall.
const enrollByIp = new FailureLimiter(8, 10 * 60_000);
const enrollAll = new FailureLimiter(30, 10 * 60_000);
const authByIp = new FailureLimiter(30, 10 * 60_000);
const adminByIp = new FailureLimiter(8, 10 * 60_000);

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

function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "?";
}

type Body = Record<string, unknown>;

async function deviceFor(req: IncomingMessage, res: ServerResponse, body: Body): Promise<Device | null> {
  const ip = clientIp(req);
  if (authByIp.blocked(ip)) {
    send(res, 429, { ok: false, error: "Trop d'essais. Réessayez dans quelques minutes." });
    return null;
  }
  const device = await authenticate(pool, body.key);
  if (!device) {
    authByIp.fail(ip);
    send(res, 401, { ok: false, error: "Appareil non autorisé. Demandez une nouvelle invitation au gérant." });
    return null;
  }
  // 403, not 401: a suspended shop must not make its devices forget their key.
  if (device.suspended) {
    send(res, 403, { ok: false, suspended: true, error: "Cette boutique est suspendue. Contactez l'administrateur." });
    return null;
  }
  return device;
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  res.on("finish", () => recordRequest(path, res.statusCode));
  if (req.method === "OPTIONS") return send(res, 204, null);
  if (req.method === "GET" && path === "/admin") {
    if (!ADMIN_KEY) return send(res, 404, { ok: false, error: "Adresse inconnue." });
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Content-Security-Policy": ADMIN_CSP });
    return void res.end(adminPage);
  }
  if (req.method === "GET" && path === "/") return send(res, 200, { ok: true, service: "boutik-vinker", version: 4 });
  if (req.method !== "POST" || !["/enroll", "/sync", "/invite", "/devices", "/admin"].includes(path)) {
    return send(res, 404, { ok: false, error: "Adresse inconnue." });
  }

  try {
    const parsed: unknown = JSON.parse(await readBody(req));
    if (!parsed || typeof parsed !== "object") return send(res, 400, { ok: false, error: "Requête invalide." });
    const body = parsed as Body;

    if (path === "/admin") {
      const ip = clientIp(req);
      if (!ADMIN_KEY) return send(res, 404, { ok: false, error: "Adresse inconnue." });
      if (adminByIp.blocked(ip)) return send(res, 429, { ok: false, error: "Trop d'essais. Réessayez dans quelques minutes." });
      if (!checkAdminKey(ADMIN_KEY, body.adminKey)) {
        adminByIp.fail(ip);
        // Kept in the login journal; the third failure from one address in ten minutes raises an alert.
        void recordAdminLogin(pool, ip, false)
          .then(() => recentAdminFailures(pool, ip))
          .then((failures) => (failures === 3 ? sendAll(configuredChannels(), `Boutik-Vinker : 3 tentatives de connexion à l'administration avec une mauvaise clé depuis ${ip}.`) : null))
          .catch(() => {});
        return send(res, 401, { ok: false, error: "Clé d'administrateur incorrecte." });
      }
      try {
        if (body.action === "login") await recordAdminLogin(pool, ip, true);
        return send(res, 200, { ok: true, ...publicUrls(), ...(await adminAction(pool, body)) });
      } catch (error) {
        // A refused request is the caller's mistake (400); anything else falls through to the 500 handler.
        if (error instanceof AdminError) return send(res, 400, { ok: false, error: error.message });
        throw error;
      }
    }

    if (path === "/enroll") {
      const ip = clientIp(req);
      if (enrollByIp.blocked(ip) || enrollAll.blocked("all")) {
        return send(res, 429, { ok: false, error: "Trop d'essais. Réessayez dans quelques minutes." });
      }
      const enrolled = typeof body.code === "string" ? await enrollDevice(pool, body.code, typeof body.name === "string" ? body.name : "") : null;
      if (!enrolled) {
        enrollByIp.fail(ip);
        enrollAll.fail("all");
        return send(res, 401, { ok: false, error: "Code invalide, déjà utilisé ou expiré. Demandez-en un nouveau au gérant." });
      }
      return send(res, 200, { ok: true, key: enrolled.key, role: enrolled.role, deviceId: enrolled.deviceId, shopName: enrolled.shopName });
    }

    const device = await deviceFor(req, res, body);
    if (!device) return;

    if (path === "/sync") {
      if (body.action === "push") {
        const operations = Array.isArray(body.operations) ? body.operations : [];
        const results = await pushOperations(pool, operations, undefined, (op) => canPush(device.role, op.type, op.payload), device.shopId, true);
        return send(res, 200, { ok: true, results, role: device.role });
      }
      if (body.action === "pull") {
        return send(res, 200, { ok: true, role: device.role, ...(await pullOperations(pool, Number(body.sinceSeq) || 0, device.shopId, device.role === "till" ? redactAll : undefined, Number(body.limit) || undefined)) });
      }
      return send(res, 400, { ok: false, error: "Action inconnue." });
    }

    if (device.role !== "owner") return send(res, 403, { ok: false, error: "Réservé à un appareil de gérant." });

    if (path === "/invite") {
      const role = body.role === "owner" ? "owner" : "till";
      return send(res, 200, { ok: true, ...publicUrls(), ...(await createInvite(pool, role, device.id, device.shopId)) });
    }

    if (body.action === "revoke") {
      const id = typeof body.id === "string" ? body.id : "";
      if (id === device.id) return send(res, 400, { ok: false, error: "Vous ne pouvez pas retirer l'appareil que vous utilisez." });
      return send(res, 200, { ok: true, revoked: await revokeDevice(pool, id, device.shopId) });
    }
    return send(res, 200, { ok: true, currentId: device.id, devices: await listDevices(pool, device.shopId) });
  } catch (error) {
    console.error(error);
    recordError(path, error instanceof Error ? error.message : String(error));
    return send(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

startBackupScheduler(DATABASE_URL);
startAlertScheduler(pool, async () => (await overview(pool)).alerts as AlertLike[]);

server.listen(PORT, () => {
  console.log(`Boutik-Vinker sync : http://localhost:${PORT} (appareils inscrits par code d'invitation)`);
});
