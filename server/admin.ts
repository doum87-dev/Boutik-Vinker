import { randomInt } from "node:crypto";
import { AdminError } from "./errors.ts";
import { hashPin, isWeakPin, PIN_LENGTH } from "../src/domain/pin.ts";
import { sensitiveEvents } from "./sensitive.ts";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { writeFileSync } from "node:fs";
import type pg from "pg";
import { createInvite, listDevices, revokeDevice } from "./auth.ts";
import { normalizePermissions, OWNER_PERMISSIONS, permissionLabel, PERMISSION_IDS, type PermissionMap } from "../src/domain/permissions.ts";
import { pushOperations } from "./journal.ts";
import { backupDir, backupAlerts, listBackups, hoursSince } from "./backup.ts";
import { alertRuntime, trackedAlerts } from "./alertsJob.ts";
import { backupState, latestBackup, triggerBackup } from "./backupJob.ts";
import { configuredChannels, quietWindow, sendAll } from "./notify.ts";
import { fillDays, metricsSnapshot } from "./metrics.ts";
import { publicFile, publicUrls } from "./publicUrls.ts";
import { createShop } from "./shops.ts";

/**
 * Operator control tower (served at /admin). It is NOT part of the shop app: it needs ADMIN_KEY
 * from server/.env. It follows activity (counts, devices, last sync), manages shops, devices and
 * users' rights, and keeps an audit trail of every action. It never shows a shop's sales amounts,
 * products, stock or customers.
 */

export function checkAdminKey(expected: string | undefined, given: unknown): boolean {
  if (!expected || expected.length < 16 || typeof given !== "string") return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(given).digest();
  return timingSafeEqual(a, b);
}

const DAY = 24 * 60 * 60 * 1000;

export interface ShopOverview {
  id: string;
  name: string;
  createdAt: string;
  suspended: boolean;
  ownerDevices: number;
  tillDevices: number;
  online: number;
  dormant: number;
  lastSeen: string | null;
  lastActivity: string | null;
  operations: number;
  salesDay: number;
  salesWeek: number;
  pendingInvites: number;
  ownerAccounts: number;
  sellerAccounts: number;
}

export interface Alert {
  level: "warn" | "info";
  shopId: string;
  shopName: string;
  text: string;
}

/** What needs the operator's attention, most urgent first. Pure, so it is easy to test. */
export function computeAlerts(shops: ShopOverview[], now: number = Date.now()): Alert[] {
  const alerts: Alert[] = [];
  for (const shop of shops) {
    const add = (level: Alert["level"], text: string) => alerts.push({ level, shopId: shop.id, shopName: shop.name, text });
    const age = now - new Date(shop.createdAt).getTime();
    if (shop.suspended) add("info", "Boutique suspendue : ses appareils ne se synchronisent plus.");
    if (!shop.suspended && shop.operations > 0 && shop.ownerAccounts === 0) {
      add("warn", "Aucun gérant actif : personne ne peut gérer cette boutique.");
    }
    if (!shop.suspended && shop.ownerDevices + shop.tillDevices === 0 && age > 60 * 60 * 1000) {
      add("warn", "Aucun appareil connecté : l'invitation du gérant n'a pas été utilisée.");
    }
    const last = shop.lastActivity ? new Date(shop.lastActivity).getTime() : null;
    if (!shop.suspended && shop.operations > 0 && last !== null && now - last > 7 * DAY) {
      add("warn", `Aucune activité depuis ${Math.floor((now - last) / DAY)} jours.`);
    }
    if (shop.dormant > 0) add("info", `${shop.dormant} appareil${shop.dormant > 1 ? "s" : ""} sans connexion depuis plus de 7 jours.`);
  }
  return alerts.sort((a, b) => (a.level === b.level ? 0 : a.level === "warn" ? -1 : 1));
}

async function shopRow(pool: pg.Pool, id: unknown): Promise<{ id: string; name: string }> {
  if (typeof id !== "string") throw new AdminError("Boutique inconnue.");
  const found = await pool.query<{ id: string; name: string }>("SELECT id, name FROM shops WHERE id = $1", [id]);
  if (!found.rows[0]) throw new AdminError("Boutique inconnue.");
  return found.rows[0];
}

async function audit(pool: pg.Pool, action: string, shop: { id: string; name: string } | null, detail = ""): Promise<void> {
  await pool.query("INSERT INTO admin_audit (action, shop_id, shop_name, detail) VALUES ($1, $2, $3, $4)", [action, shop?.id ?? null, shop?.name ?? null, detail.slice(0, 300)]);
}

interface SellerRow {
  shopId: string;
  id: string;
  name: string;
  role: "owner" | "seller";
  active: boolean;
  /** Rights taken away from an owner (a right not listed is granted). */
  permissions: PermissionMap;
  updatedAt: string;
  payload: Record<string, unknown>;
}

/** The latest version of each seller, in the same order the app replays the journal. */
async function latestSellers(pool: pg.Pool, shopId: string | null): Promise<SellerRow[]> {
  const rows = await pool.query<{ shop_id: string; payload: Record<string, unknown> }>(
    `SELECT DISTINCT ON (shop_id, payload->>'id') shop_id, payload
     FROM operations WHERE type = 'seller.upsert' AND ($1::text IS NULL OR shop_id = $1)
     ORDER BY shop_id, payload->>'id', created_at DESC, id DESC`,
    [shopId],
  );
  return rows.rows.map((row) => ({
    shopId: row.shop_id,
    id: String(row.payload.id ?? ""),
    name: String(row.payload.name ?? ""),
    role: row.payload.role === "owner" ? "owner" : "seller",
    active: row.payload.active !== false,
    permissions: normalizePermissions(row.payload.permissions) ?? {},
    updatedAt: String(row.payload.updatedAt ?? ""),
    payload: row.payload,
  }));
}

async function recentAudit(pool: pg.Pool, shopId: string | null, limit: number): Promise<unknown[]> {
  const rows = await pool.query<{ at: Date; action: string; shop_id: string | null; shop_name: string | null; detail: string | null }>(
    "SELECT at, action, shop_id, shop_name, detail FROM admin_audit WHERE ($1::text IS NULL OR shop_id = $1) ORDER BY id DESC LIMIT $2",
    [shopId, limit],
  );
  return rows.rows.map((row) => ({ at: row.at.toISOString(), action: row.action, shopId: row.shop_id, shopName: row.shop_name, detail: row.detail ?? "" }));
}

export async function overview(pool: pg.Pool): Promise<Record<string, unknown>> {
  const rows = await pool.query(`
    SELECT s.id, s.name, s.created_at, s.suspended_at,
      (SELECT count(*) FROM devices d WHERE d.shop_id = s.id AND d.role = 'owner' AND d.revoked_at IS NULL) AS owner_devices,
      (SELECT count(*) FROM devices d WHERE d.shop_id = s.id AND d.role = 'till' AND d.revoked_at IS NULL) AS till_devices,
      (SELECT count(*) FROM devices d WHERE d.shop_id = s.id AND d.revoked_at IS NULL AND d.last_seen > now() - interval '10 minutes') AS online,
      (SELECT count(*) FROM devices d WHERE d.shop_id = s.id AND d.revoked_at IS NULL AND d.created_at < now() - interval '7 days' AND (d.last_seen IS NULL OR d.last_seen < now() - interval '7 days')) AS dormant,
      (SELECT max(last_seen) FROM devices d WHERE d.shop_id = s.id) AS last_seen,
      (SELECT max(received_at) FROM operations o WHERE o.shop_id = s.id) AS last_activity,
      (SELECT count(*) FROM operations o WHERE o.shop_id = s.id) AS operations,
      (SELECT count(*) FROM operations o WHERE o.shop_id = s.id AND o.type = 'sale.create' AND o.received_at > now() - interval '1 day') AS sales_day,
      (SELECT count(*) FROM operations o WHERE o.shop_id = s.id AND o.type = 'sale.create' AND o.received_at > now() - interval '7 days') AS sales_week,
      (SELECT count(*) FROM invites i WHERE i.shop_id = s.id AND i.used_at IS NULL AND i.expires_at > now()) AS pending_invites
    FROM shops s ORDER BY s.created_at`);
  const sellers = await latestSellers(pool, null);
  const shops: ShopOverview[] = rows.rows.map((row) => {
    const mine = sellers.filter((seller) => seller.shopId === row.id && seller.active);
    return {
      id: row.id,
      name: row.name,
      createdAt: row.created_at.toISOString(),
      suspended: Boolean(row.suspended_at),
      ownerDevices: Number(row.owner_devices),
      tillDevices: Number(row.till_devices),
      online: Number(row.online),
      dormant: Number(row.dormant),
      lastSeen: row.last_seen ? row.last_seen.toISOString() : null,
      lastActivity: row.last_activity ? row.last_activity.toISOString() : null,
      operations: Number(row.operations),
      salesDay: Number(row.sales_day),
      salesWeek: Number(row.sales_week),
      pendingInvites: Number(row.pending_invites),
      ownerAccounts: mine.filter((seller) => seller.role === "owner").length,
      sellerAccounts: mine.filter((seller) => seller.role === "seller").length,
    };
  });
  const alerts = [...backupAlerts(latestBackup()?.at ?? null, backupState.lastError), ...computeAlerts(shops)].sort((a, b) => (a.level === b.level ? 0 : a.level === "warn" ? -1 : 1));
  const totals = {
    shops: shops.length,
    shopsOnline: shops.filter((shop) => shop.online > 0).length,
    devicesOnline: shops.reduce((sum, shop) => sum + shop.online, 0),
    devices: shops.reduce((sum, shop) => sum + shop.ownerDevices + shop.tillDevices, 0),
    salesDay: shops.reduce((sum, shop) => sum + shop.salesDay, 0),
    alerts: alerts.filter((alert) => alert.level === "warn").length,
  };
  return { shops, alerts, totals, activity: await activity(pool), audit: await recentAudit(pool, null, 15) };
}

/** Operations and sales received per day over the last 14 days (UTC), all shops together. */
async function activity(pool: pg.Pool): Promise<Array<{ day: string; sales: number; ops: number }>> {
  const rows = await pool.query<{ day: string; sales: string; ops: string }>(
    `SELECT to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
            count(*) FILTER (WHERE type = 'sale.create') AS sales, count(*) AS ops
     FROM operations WHERE received_at > now() - interval '15 days' GROUP BY 1`,
  );
  return fillDays(rows.rows.map((row) => ({ day: row.day, sales: Number(row.sales), ops: Number(row.ops) })), new Date().toISOString().slice(0, 10), 14);
}

function backupInfo(): Record<string, unknown> {
  const files = listBackups();
  const last = files[0] ?? null;
  return {
    backups: {
      dir: backupDir(),
      auto: process.env.BACKUP_AUTO !== "0",
      running: backupState.running,
      lastError: backupState.lastError,
      ageHours: last ? Math.round((hoursSince(last.at) ?? 0) * 10) / 10 : null,
      files: files.slice(0, 30),
    },
  };
}

async function health(pool: pg.Pool): Promise<Record<string, unknown>> {
  const started = performance.now();
  await pool.query("SELECT 1");
  const latencyMs = Math.round(performance.now() - started);
  const db = (await pool.query<{ size: string; version: string }>("SELECT pg_database_size(current_database()) AS size, version() AS version")).rows[0];
  const counts = (
    await pool.query<Record<string, string>>(
      `SELECT (SELECT count(*) FROM shops) AS shops, (SELECT count(*) FROM devices) AS devices, (SELECT count(*) FROM invites) AS invites,
              (SELECT count(*) FROM operations) AS operations, (SELECT count(*) FROM admin_audit) AS audit`,
    )
  ).rows[0];
  return {
    server: { node: process.version, platform: process.platform, uptimeSec: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / 1048576) },
    database: {
      latencyMs,
      sizeMb: Math.round((Number(db.size) / 1048576) * 10) / 10,
      version: db.version.split(" ").slice(0, 2).join(" "),
      pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount },
      rows: Object.fromEntries(Object.entries(counts).map(([name, value]) => [name, Number(value)])),
    },
    traffic: metricsSnapshot(),
  };
}

/** A fresh six-digit code that is not a trivial one (123456, 000000…). */
export function generateResetPin(): string {
  for (;;) {
    const pin = String(randomInt(0, 10 ** PIN_LENGTH)).padStart(PIN_LENGTH, "0");
    if (!isWeakPin(pin)) return pin;
  }
}

export async function recordAdminLogin(pool: pg.Pool, ip: string, ok: boolean): Promise<void> {
  await pool.query("INSERT INTO admin_logins (ip, ok) VALUES ($1, $2)", [ip.slice(0, 64), ok]);
}

/** Failed attempts from this address in the last ten minutes, this one included. */
export async function recentAdminFailures(pool: pg.Pool, ip: string): Promise<number> {
  const row = await pool.query<{ n: string }>("SELECT count(*) AS n FROM admin_logins WHERE ip = $1 AND NOT ok AND at > now() - interval '10 minutes'", [ip.slice(0, 64)]);
  return Number(row.rows[0]?.n ?? 0);
}

export async function adminAction(pool: pg.Pool, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  switch (body.action) {
    case "login":
      return {};

    case "logins": {
      const rows = await pool.query<{ at: Date; ip: string; ok: boolean }>("SELECT at, ip, ok FROM admin_logins ORDER BY id DESC LIMIT 40");
      return { logins: rows.rows.map((row) => ({ at: row.at.toISOString(), ip: row.ip, ok: row.ok })) };
    }

    case "sensitive":
      return { events: await sensitiveEvents(pool, typeof body.shopId === "string" && body.shopId ? body.shopId : null) };

    case "resetPin": {
      const shop = await shopRow(pool, body.shopId);
      const target = (await latestSellers(pool, shop.id)).find((seller) => seller.id === body.sellerId);
      if (!target) throw new AdminError("Utilisateur inconnu.");
      const pin = generateResetPin();
      // Later than anything the person's devices wrote, so this version is the one the app keeps.
      const now = new Date(Math.max(Date.now(), Date.parse(target.updatedAt) + 1 || 0)).toISOString();
      const next = { ...target.payload, pin: await hashPin(pin), pinLength: PIN_LENGTH, updatedAt: now };
      const [result] = await pushOperations(pool, [{ id: randomUUID(), type: "seller.upsert", payload: next, createdAt: now, deviceId: "admin" }], undefined, undefined, shop.id);
      if (result?.status !== "applied") throw new AdminError("Le serveur a refusé ce changement.");
      // The code itself is shown once, to the administrator; only the fact is kept.
      await audit(pool, "Code réinitialisé", shop, target.name);
      return { name: target.name, pin };
    }

    case "list":
    case "overview":
      return await overview(pool);

    case "create": {
      const shop = await createShop(pool, typeof body.name === "string" ? body.name : "");
      await audit(pool, "Boutique créée", shop);
      return { shop, invite: await createInvite(pool, "owner", "admin", shop.id) };
    }

    case "detail": {
      const shop = await shopRow(pool, body.shopId);
      const invites = await pool.query<{ code_hash: string; role: string; expires_at: Date; created_by: string | null }>(
        "SELECT code_hash, role, expires_at, created_by FROM invites WHERE shop_id = $1 AND used_at IS NULL AND expires_at > now() ORDER BY expires_at",
        [shop.id],
      );
      const state = await pool.query<{ suspended_at: Date | null }>("SELECT suspended_at FROM shops WHERE id = $1", [shop.id]);
      const users = (await latestSellers(pool, shop.id))
        .map((seller) => ({ id: seller.id, name: seller.name, role: seller.role, active: seller.active, permissions: seller.permissions, updatedAt: seller.updatedAt }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return {
        shop: { ...shop, suspended: Boolean(state.rows[0]?.suspended_at) },
        users,
        catalog: OWNER_PERMISSIONS,
        devices: await listDevices(pool, shop.id),
        invites: invites.rows.map((row) => ({ id: row.code_hash, role: row.role, expiresAt: row.expires_at.toISOString(), createdBy: row.created_by ?? "" })),
        audit: await recentAudit(pool, shop.id, 30),
      };
    }

    case "invite": {
      const shop = await shopRow(pool, body.shopId);
      const role = body.role === "till" ? "till" : "owner";
      const invite = await createInvite(pool, role, "admin", shop.id);
      await audit(pool, role === "owner" ? "Invitation gérant créée" : "Invitation caisse créée", shop);
      return { invite };
    }

    case "cancelInvite": {
      const shop = await shopRow(pool, body.shopId);
      const done = await pool.query("UPDATE invites SET expires_at = now() WHERE code_hash = $1 AND shop_id = $2 AND used_at IS NULL", [String(body.id ?? ""), shop.id]);
      if (done.rowCount) await audit(pool, "Invitation annulée", shop);
      return { cancelled: Boolean(done.rowCount) };
    }

    case "revoke": {
      const shop = await shopRow(pool, body.shopId);
      const id = typeof body.id === "string" ? body.id : "";
      const name = (await pool.query<{ name: string }>("SELECT name FROM devices WHERE id = $1 AND shop_id = $2", [id, shop.id])).rows[0]?.name ?? "";
      const revoked = await revokeDevice(pool, id, shop.id);
      if (revoked) await audit(pool, "Appareil retiré", shop, name);
      return { revoked };
    }

    case "devices": {
      const shop = await shopRow(pool, body.shopId);
      return { devices: await listDevices(pool, shop.id) };
    }

    case "setSeller": {
      const shop = await shopRow(pool, body.shopId);
      const sellers = await latestSellers(pool, shop.id);
      const target = sellers.find((seller) => seller.id === body.sellerId);
      if (!target) throw new AdminError("Utilisateur inconnu.");
      const role = body.role === undefined ? target.role : body.role === "owner" ? "owner" : "seller";
      const active = body.active === undefined ? target.active : Boolean(body.active);
      let permissions = target.permissions;
      if (body.permissions !== undefined) {
        if (!body.permissions || typeof body.permissions !== "object" || Array.isArray(body.permissions)) throw new AdminError("Droits invalides.");
        // The form sends what is allowed: a known right set to false is taken away, anything else is granted.
        permissions = normalizePermissions(body.permissions) ?? {};
        if (Object.keys(body.permissions as object).some((key) => !PERMISSION_IDS.includes(key))) throw new AdminError("Droit inconnu.");
      }
      const permsBefore = Object.keys(target.permissions).sort().join(",");
      const permsAfter = Object.keys(permissions).sort().join(",");
      const wasActiveOwner = target.role === "owner" && target.active;
      const stillActiveOwner = role === "owner" && active;
      const otherOwners = sellers.filter((seller) => seller.id !== target.id && seller.role === "owner" && seller.active).length;
      if (wasActiveOwner && !stillActiveOwner && otherOwners === 0) throw new AdminError("Gardez au moins un gérant actif dans la boutique.");
      if (role === target.role && active === target.active && permsBefore === permsAfter) return { changed: false };
      // Later than anything the seller's devices wrote, so that this version is the one the app keeps.
      const now = new Date(Math.max(Date.now(), Date.parse(target.updatedAt) + 1 || 0)).toISOString();
      // The whole seller is rewritten (PIN hash included): the app replays the journal and keeps the last version.
      const { permissions: _old, ...rest } = target.payload;
      const next = { ...rest, role, active, ...(Object.keys(permissions).length ? { permissions } : {}), updatedAt: now };
      const [result] = await pushOperations(pool, [{ id: randomUUID(), type: "seller.upsert", payload: next, createdAt: now, deviceId: "admin" }], undefined, undefined, shop.id);
      if (result?.status !== "applied") throw new AdminError("Le serveur a refusé ce changement.");
      const what =
        role !== target.role
          ? `${target.name} : ${role === "owner" ? "devient gérant" : "devient vendeur"}`
          : active !== target.active
            ? `${target.name} : ${active ? "réactivé" : "désactivé"}`
            : `${target.name} : ${Object.keys(permissions).length ? "droits retirés : " + Object.keys(permissions).map(permissionLabel).join(", ") : "tous les droits rendus"}`;
      await audit(pool, "Droits modifiés", shop, what);
      return { changed: true };
    }

    case "suspend":
    case "resume": {
      const shop = await shopRow(pool, body.shopId);
      const suspend = body.action === "suspend";
      await pool.query(`UPDATE shops SET suspended_at = ${suspend ? "now()" : "NULL"} WHERE id = $1`, [shop.id]);
      await audit(pool, suspend ? "Boutique suspendue" : "Boutique réactivée", shop);
      return { suspended: suspend };
    }

    case "delete": {
      const shop = await shopRow(pool, body.shopId);
      // The caller must type the shop's exact name: a slip of the finger cannot wipe a shop.
      if (typeof body.confirmName !== "string" || body.confirmName.trim() !== shop.name) {
        throw new AdminError("Le nom saisi ne correspond pas : rien n'a été supprimé.");
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const operations = await client.query("DELETE FROM operations WHERE shop_id = $1", [shop.id]);
        const devices = await client.query("DELETE FROM devices WHERE shop_id = $1", [shop.id]);
        await client.query("DELETE FROM invites WHERE shop_id = $1", [shop.id]);
        await client.query("DELETE FROM alert_state WHERE shop_id = $1", [shop.id]);
        await client.query("DELETE FROM shops WHERE id = $1", [shop.id]);
        await client.query("INSERT INTO admin_audit (action, shop_id, shop_name, detail) VALUES ($1, $2, $3, $4)", ["Boutique supprimée", shop.id, shop.name, `${operations.rowCount ?? 0} opérations, ${devices.rowCount ?? 0} appareils`]);
        await client.query("COMMIT");
        return { deleted: { name: shop.name, operations: operations.rowCount ?? 0, devices: devices.rowCount ?? 0 } };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    case "audit":
      return { audit: await recentAudit(pool, typeof body.shopId === "string" ? body.shopId : null, 200) };

    case "users": {
      const names = new Map((await pool.query<{ id: string; name: string }>("SELECT id, name FROM shops")).rows.map((row) => [row.id, row.name]));
      const users = (await latestSellers(pool, null))
        .map((seller) => ({ shopId: seller.shopId, shopName: names.get(seller.shopId) ?? "", id: seller.id, name: seller.name, role: seller.role, active: seller.active, permissions: seller.permissions }))
        .sort((a, b) => a.shopName.localeCompare(b.shopName) || a.name.localeCompare(b.name));
      return { users, catalog: OWNER_PERMISSIONS };
    }

    case "devicesAll": {
      const rows = await pool.query<{ id: string; name: string; role: string; created_at: Date; last_seen: Date | null; revoked_at: Date | null; shop_id: string; shop_name: string }>(
        "SELECT d.id, d.name, d.role, d.created_at, d.last_seen, d.revoked_at, d.shop_id, s.name AS shop_name FROM devices d JOIN shops s ON s.id = d.shop_id ORDER BY d.last_seen DESC NULLS LAST, d.created_at DESC",
      );
      return {
        devices: rows.rows.map((row) => ({
          id: row.id,
          name: row.name,
          role: row.role,
          shopId: row.shop_id,
          shopName: row.shop_name,
          createdAt: row.created_at.toISOString(),
          lastSeen: row.last_seen ? row.last_seen.toISOString() : null,
          revoked: Boolean(row.revoked_at),
        })),
      };
    }

    case "invitesAll": {
      const rows = await pool.query<{ code_hash: string; role: string; expires_at: Date; created_by: string | null; shop_id: string; shop_name: string }>(
        "SELECT i.code_hash, i.role, i.expires_at, i.created_by, i.shop_id, s.name AS shop_name FROM invites i JOIN shops s ON s.id = i.shop_id WHERE i.used_at IS NULL AND i.expires_at > now() ORDER BY i.expires_at",
      );
      return { invites: rows.rows.map((row) => ({ id: row.code_hash, role: row.role, expiresAt: row.expires_at.toISOString(), createdBy: row.created_by ?? "", shopId: row.shop_id, shopName: row.shop_name })) };
    }

    case "health":
      return await health(pool);

    case "backups":
      return backupInfo();

    case "backupNow": {
      const url = process.env.DATABASE_URL;
      if (!url) throw new AdminError("DATABASE_URL manquant.");
      const result = await triggerBackup(url);
      if (!result.ok) throw new AdminError(result.error);
      await audit(pool, "Sauvegarde manuelle", null, `${result.file.name} · ${Math.round(result.file.sizeBytes / 1024)} Ko`);
      return backupInfo();
    }

    case "notifyStatus":
      return {
        notify: {
          channels: configuredChannels().map(({ id, label, target }) => ({ id, label, target })),
          quiet: quietWindow(),
          auto: process.env.ALERTS_AUTO !== "0",
          runtime: { ...alertRuntime },
          tracked: await trackedAlerts(pool),
        },
      };

    case "notifyTest": {
      const channels = configuredChannels();
      if (!channels.length) throw new AdminError("Aucun canal configuré : renseignez CALLMEBOT_PHONE et CALLMEBOT_APIKEY (ou ALERT_WEBHOOK_URL) dans server/.env, puis redémarrez le serveur.");
      const results = await sendAll(channels, "✅ Boutik-Vinker : message de test de la tour de contrôle. Les alertes arriveront ici.");
      await audit(pool, "Message de test des alertes", null, results.map((result) => `${result.channel} : ${result.ok ? "ok" : result.error}`).join(" ; "));
      return { results };
    }

    case "getPublic":
      return { public: publicUrls() };

    case "setPublic": {
      const clean = (value: unknown): string => {
        const text = typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";
        if (text && !/^https?:\/\/[^\s]+$/i.test(text)) throw new AdminError("Adresse invalide : elle doit commencer par https:// (ou http://).");
        return text;
      };
      const next = { appUrl: clean(body.appUrl), serverUrl: clean(body.serverUrl) };
      writeFileSync(publicFile(), `${JSON.stringify(next, null, 2)}\n`);
      await audit(pool, "Adresses publiques modifiées", null, `${next.appUrl || "—"} · ${next.serverUrl || "—"}`);
      return { public: publicUrls() };
    }

    default:
      throw new AdminError("Action inconnue.");
  }
}
