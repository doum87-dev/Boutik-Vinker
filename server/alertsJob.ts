import type pg from "pg";
import { recordError } from "./metrics.ts";
import { alertKey, buildMessage, configuredChannels, inQuietHours, planNotifications, quietWindow, sendAll, type AlertLike, type AlertRow, type Channel, type Plan } from "./notify.ts";
import { publicUrls } from "./publicUrls.ts";

/** What the scheduler last did, shown in the control tower. */
export const alertRuntime: { lastRun: string | null; lastSentAt: string | null; lastError: string | null } = {
  lastRun: null,
  lastSentAt: null,
  lastError: null,
};

export type CycleResult = { skipped: string } | { sent: boolean; plan: Plan; error?: string };

interface StateRow {
  key: string;
  shop_name: string | null;
  text: string | null;
  last_notified: Date | null;
  resolved_at: Date | null;
}

/**
 * One pass: compare the current warnings with what was already announced, then message the operator
 * only about what changed. State is saved only after a message really left, so a failed send is retried.
 */
export async function runAlertCycle(
  pool: pg.Pool,
  getAlerts: () => Promise<AlertLike[]>,
  options: { now?: Date; channels?: Channel[]; consoleUrl?: string } = {},
): Promise<CycleResult> {
  const now = options.now ?? new Date();
  const channels = options.channels ?? configuredChannels();
  alertRuntime.lastRun = now.toISOString();
  if (!channels.length) return { skipped: "aucun canal configuré" };
  const quiet = quietWindow();
  if (inQuietHours(now.getHours(), quiet.from, quiet.to)) return { skipped: "heures calmes" };

  const active = await getAlerts();
  const stored = await pool.query<StateRow>("SELECT key, shop_name, text, last_notified, resolved_at FROM alert_state");
  const rows: AlertRow[] = stored.rows.map((row) => ({ key: row.key, lastNotified: row.last_notified?.toISOString() ?? null, resolvedAt: row.resolved_at?.toISOString() ?? null }));
  const plan = planNotifications(active, rows, now.getTime());
  if (!plan.fresh.length && !plan.reminders.length && !plan.resolved.length) return { sent: false, plan };

  const resolvedTexts = plan.resolved.map((key) => {
    const row = stored.rows.find((item) => item.key === key);
    return `${row?.shop_name ?? "Serveur"} — ${row?.text ?? "alerte"}`;
  });
  const url = options.consoleUrl ?? (publicUrls().serverUrl ? `${publicUrls().serverUrl}/admin` : "");
  const message = buildMessage({ fresh: plan.fresh, reminders: plan.reminders, resolvedTexts }, url);
  const results = await sendAll(channels, message, [...plan.fresh, ...plan.reminders]);

  if (!results.some((result) => result.ok)) {
    const error = results.map((result) => `${result.channel} : ${result.error}`).join(" ; ");
    alertRuntime.lastError = error;
    recordError("alertes", error);
    return { sent: false, plan, error };
  }
  alertRuntime.lastError = results.filter((result) => !result.ok).map((result) => `${result.channel} : ${result.error}`).join(" ; ") || null;
  alertRuntime.lastSentAt = now.toISOString();
  for (const alert of [...plan.fresh, ...plan.reminders]) {
    await pool.query(
      `INSERT INTO alert_state (key, shop_id, shop_name, text, first_seen, last_notified, resolved_at)
       VALUES ($1, $2, $3, $4, now(), now(), NULL)
       ON CONFLICT (key) DO UPDATE SET shop_name = EXCLUDED.shop_name, text = EXCLUDED.text, last_notified = now(),
         first_seen = CASE WHEN alert_state.resolved_at IS NOT NULL THEN now() ELSE alert_state.first_seen END, resolved_at = NULL`,
      [alertKey(alert), alert.shopId, alert.shopName, alert.text],
    );
  }
  if (plan.resolved.length) await pool.query("UPDATE alert_state SET resolved_at = now() WHERE key = ANY($1)", [plan.resolved]);
  return { sent: true, plan };
}

/** Every 5 minutes. ALERTS_AUTO=0 turns it off. */
export function startAlertScheduler(pool: pg.Pool, getAlerts: () => Promise<AlertLike[]>): void {
  if (process.env.ALERTS_AUTO === "0") return;
  const tick = () => {
    runAlertCycle(pool, getAlerts).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      alertRuntime.lastError = message;
      recordError("alertes", message);
    });
  };
  setTimeout(tick, 45_000).unref();
  setInterval(tick, 5 * 60_000).unref();
  const channels = configuredChannels();
  console.log(channels.length ? `Alertes : ${channels.map((channel) => channel.label).join(", ")}` : "Alertes : aucun canal configuré (WhatsApp ou webhook dans server/.env).");
}

export async function trackedAlerts(pool: pg.Pool): Promise<Array<{ shopName: string; text: string; firstSeen: string; lastNotified: string | null }>> {
  const rows = await pool.query<{ shop_name: string; text: string; first_seen: Date; last_notified: Date | null }>(
    "SELECT shop_name, text, first_seen, last_notified FROM alert_state WHERE resolved_at IS NULL ORDER BY first_seen",
  );
  return rows.rows.map((row) => ({ shopName: row.shop_name, text: row.text, firstSeen: row.first_seen.toISOString(), lastNotified: row.last_notified?.toISOString() ?? null }));
}
