import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import type pg from "pg";
import { alertRuntime, runAlertCycle } from "./alertsJob.ts";
import { alertKey, buildMessage, configuredChannels, inQuietHours, planNotifications, quietWindow, sendAll, type AlertLike, type AlertRow } from "./notify.ts";

const NOW = new Date("2026-11-29T12:00:00Z").getTime();
const warn = (text: string, shopId = "s1", shopName = "Chez Awa"): AlertLike => ({ level: "warn", shopId, shopName, text });

describe("quelles alertes annoncer", () => {
  test("une nouvelle alerte est annoncée, une alerte déjà annoncée récemment ne l'est pas", () => {
    const rows: AlertRow[] = [{ key: alertKey(warn("Aucun gérant actif.")), lastNotified: "2026-11-29T08:00:00Z", resolvedAt: null }];
    const plan = planNotifications([warn("Aucun gérant actif."), warn("Aucune activité depuis 8 jours.")], rows, NOW);
    expect(plan.fresh.map((a) => a.text)).toEqual(["Aucune activité depuis 8 jours."]);
    expect(plan.reminders).toEqual([]);
    expect(plan.resolved).toEqual([]);
  });

  test("un rappel part après 24 h tant que l'alerte dure", () => {
    const rows: AlertRow[] = [{ key: alertKey(warn("Aucun gérant actif.")), lastNotified: "2026-11-28T10:00:00Z", resolvedAt: null }];
    expect(planNotifications([warn("Aucun gérant actif.")], rows, NOW).reminders).toHaveLength(1);
  });

  test("« depuis 8 jours » puis « depuis 9 jours » restent la même alerte", () => {
    const rows: AlertRow[] = [{ key: alertKey(warn("Aucune activité depuis 8 jours.")), lastNotified: "2026-11-29T09:00:00Z", resolvedAt: null }];
    const plan = planNotifications([warn("Aucune activité depuis 9 jours.")], rows, NOW);
    expect(plan.fresh).toEqual([]);
    expect(plan.reminders).toEqual([]);
  });

  test("une alerte qui disparaît est annoncée comme résolue, puis redevient nouvelle si elle revient", () => {
    const key = alertKey(warn("Aucun gérant actif."));
    expect(planNotifications([], [{ key, lastNotified: "2026-11-29T09:00:00Z", resolvedAt: null }], NOW).resolved).toEqual([key]);
    const back = planNotifications([warn("Aucun gérant actif.")], [{ key, lastNotified: "2026-11-29T09:00:00Z", resolvedAt: "2026-11-29T10:00:00Z" }], NOW);
    expect(back.fresh).toHaveLength(1);
    expect(back.resolved).toEqual([]);
  });

  test("les alertes d'information ne sont jamais envoyées", () => {
    const info: AlertLike = { level: "info", shopId: "s1", shopName: "Chez Awa", text: "Boutique suspendue." };
    const plan = planNotifications([info], [], NOW);
    expect(plan).toEqual({ fresh: [], reminders: [], resolved: [] });
  });
});

describe("heures calmes", () => {
  test("une plage qui passe minuit couvre la nuit", () => {
    expect(inQuietHours(23, 22, 7)).toBe(true);
    expect(inQuietHours(3, 22, 7)).toBe(true);
    expect(inQuietHours(7, 22, 7)).toBe(false);
    expect(inQuietHours(12, 22, 7)).toBe(false);
  });

  test("une plage dans la journée, et l'absence de réglage", () => {
    expect(inQuietHours(13, 12, 14)).toBe(true);
    expect(inQuietHours(14, 12, 14)).toBe(false);
    expect(inQuietHours(3, null, null)).toBe(false);
    expect(inQuietHours(3, 5, 5)).toBe(false);
  });

  test("lecture des réglages", () => {
    expect(quietWindow({ ALERT_QUIET_FROM: "22", ALERT_QUIET_TO: "7" })).toEqual({ from: 22, to: 7 });
    expect(quietWindow({ ALERT_QUIET_FROM: "", ALERT_QUIET_TO: "x" })).toEqual({ from: null, to: null });
    expect(quietWindow({})).toEqual({ from: null, to: null });
  });
});

describe("le message", () => {
  test("annonce, rappelle et résout, avec le lien de la console", () => {
    const text = buildMessage({ fresh: [warn("Aucun gérant actif.")], reminders: [warn("Aucune activité depuis 9 jours.", "s2", "B")], resolvedTexts: ["Chez Awa — Aucun appareil connecté."] }, "https://sync.exemple.com/admin");
    expect(text).toContain("1 nouvelle alerte");
    expect(text).toContain("• Chez Awa : Aucun gérant actif.");
    expect(text).toContain("Toujours en cours (1)");
    expect(text).toContain("✅ Résolu (1)");
    expect(text.endsWith("Console : https://sync.exemple.com/admin")).toBe(true);
  });
});

describe("les canaux", () => {
  const servers: Array<ReturnType<typeof createServer>> = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
  });

  async function listen(handler: (req: IncomingMessage, body: string) => number): Promise<{ url: string; seen: Array<{ url: string; body: string; auth?: string }> }> {
    const seen: Array<{ url: string; body: string; auth?: string }> = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk: Buffer) => (body += chunk.toString()));
      req.on("end", () => {
        seen.push({ url: req.url ?? "", body, auth: req.headers.authorization });
        res.statusCode = handler(req, body);
        res.end("ok");
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
  }

  test("sans réglage, aucun canal : rien ne part", () => {
    expect(configuredChannels({})).toEqual([]);
    expect(configuredChannels({ CALLMEBOT_PHONE: "+33600000000" })).toEqual([]);
  });

  test("WhatsApp (CallMeBot) reçoit le texte, le numéro et la clé, et le numéro est masqué à l'affichage", async () => {
    const mock = await listen(() => 200);
    const [channel] = configuredChannels({ CALLMEBOT_PHONE: "+33612345678", CALLMEBOT_APIKEY: "cle123", CALLMEBOT_URL: `${mock.url}/whatsapp.php` });
    expect(channel.target).toBe("+33••••78");
    expect(channel.target).not.toContain("1234");
    const [result] = await sendAll([channel], "Bonjour ⚠️ & test");
    expect(result.ok).toBe(true);
    const query = new URLSearchParams(mock.seen[0].url.split("?")[1]);
    expect(query.get("phone")).toBe("+33612345678");
    expect(query.get("apikey")).toBe("cle123");
    expect(query.get("text")).toBe("Bonjour ⚠️ & test");
  });

  test("le webhook reçoit le texte et les alertes en JSON, avec le jeton", async () => {
    const mock = await listen(() => 200);
    const [channel] = configuredChannels({ ALERT_WEBHOOK_URL: `${mock.url}/hook`, ALERT_WEBHOOK_TOKEN: "secret" });
    await sendAll([channel], "alerte", [warn("Aucun gérant actif.")]);
    const body = JSON.parse(mock.seen[0].body) as { text: string; alerts: Array<{ shop: string; text: string }> };
    expect(body.text).toBe("alerte");
    expect(body.alerts[0]).toEqual({ level: "warn", shop: "Chez Awa", text: "Aucun gérant actif." });
    expect(mock.seen[0].auth).toBe("Bearer secret");
  });

  test("un canal en panne n'empêche pas l'autre, et l'erreur est rapportée", async () => {
    const bad = await listen(() => 500);
    const good = await listen(() => 200);
    const channels = configuredChannels({ CALLMEBOT_PHONE: "+33600000000", CALLMEBOT_APIKEY: "k", CALLMEBOT_URL: `${bad.url}/x`, ALERT_WEBHOOK_URL: `${good.url}/y` });
    const results = await sendAll(channels, "test");
    expect(results.map((r) => r.ok)).toEqual([false, true]);
    expect(results[0].error).toContain("500");
  });
});

/** A tiny stand-in for the database: it only knows the three statements the alert cycle uses. */
function fakePool() {
  const rows = new Map<string, { key: string; shop_name: string; text: string; last_notified: Date | null; resolved_at: Date | null }>();
  const pool = {
    rows,
    async query(sql: string, params: unknown[] = []) {
      if (sql.startsWith("SELECT key")) return { rows: [...rows.values()] };
      if (sql.startsWith("INSERT INTO alert_state")) {
        const [key, , shopName, text] = params as string[];
        rows.set(key, { key, shop_name: shopName, text, last_notified: new Date(), resolved_at: null });
        return { rows: [] };
      }
      if (sql.startsWith("UPDATE alert_state")) {
        for (const key of params[0] as string[]) {
          const row = rows.get(key);
          if (row) row.resolved_at = new Date();
        }
        return { rows: [] };
      }
      throw new Error(`requête inattendue : ${sql.slice(0, 30)}`);
    },
  };
  return pool;
}

describe("un cycle d'alertes complet", () => {
  test("annonce une fois, se tait ensuite, puis annonce la résolution", async () => {
    const sent: string[] = [];
    const channel = { id: "webhook" as const, label: "Test", target: "test", send: async (text: string) => void sent.push(text) };
    const pool = fakePool();
    let alerts: AlertLike[] = [warn("Aucun gérant actif.")];
    const cycle = () => runAlertCycle(pool as unknown as pg.Pool, async () => alerts, { channels: [channel], consoleUrl: "" });

    expect(await cycle()).toMatchObject({ sent: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("Aucun gérant actif.");

    expect(await cycle()).toMatchObject({ sent: false });
    expect(sent).toHaveLength(1);

    alerts = [];
    expect(await cycle()).toMatchObject({ sent: true });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain("Résolu");
    expect(sent[1]).toContain("Chez Awa — Aucun gérant actif.");

    expect(await cycle()).toMatchObject({ sent: false });
    expect(sent).toHaveLength(2);
  });

  test("si l'envoi échoue, rien n'est mémorisé : il sera retenté", async () => {
    const channel = { id: "webhook" as const, label: "Test", target: "test", send: async () => { throw new Error("réseau coupé"); } };
    const pool = fakePool();
    const result = await runAlertCycle(pool as unknown as pg.Pool, async () => [warn("Aucun gérant actif.")], { channels: [channel], consoleUrl: "" });
    expect(result).toMatchObject({ sent: false, error: expect.stringContaining("réseau coupé") });
    expect(pool.rows.size).toBe(0);
    expect(alertRuntime.lastError).toContain("réseau coupé");
  });

  test("sans canal configuré, rien n'est lu ni envoyé", async () => {
    const pool = fakePool();
    const result = await runAlertCycle(pool as unknown as pg.Pool, async () => [warn("x")], { channels: [], consoleUrl: "" });
    expect(result).toEqual({ skipped: "aucun canal configuré" });
  });
});
