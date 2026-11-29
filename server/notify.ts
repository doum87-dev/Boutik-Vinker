/**
 * Alert notifications for the operator: a WhatsApp message (CallMeBot) and/or a generic webhook.
 * Nothing is sent unless a channel is configured in server/.env. The message names shops and
 * says what is wrong; it never contains sales amounts, customers, products or PINs.
 */

export interface AlertLike {
  level: "warn" | "info";
  shopId: string;
  shopName: string;
  text: string;
}

export interface Channel {
  id: "callmebot" | "webhook";
  label: string;
  /** Masked target, safe to show in the console. */
  target: string;
  send(text: string, alerts: AlertLike[]): Promise<void>;
}

export interface SendResult {
  channel: string;
  ok: boolean;
  error?: string;
}

const TIMEOUT_MS = 15_000;

function mask(value: string): string {
  return value.length <= 4 ? "••••" : `${value.slice(0, 3)}••••${value.slice(-2)}`;
}

export function configuredChannels(env: NodeJS.ProcessEnv = process.env): Channel[] {
  const channels: Channel[] = [];
  const phone = env.CALLMEBOT_PHONE?.trim();
  const apiKey = env.CALLMEBOT_APIKEY?.trim();
  if (phone && apiKey) {
    const base = env.CALLMEBOT_URL?.trim() || "https://api.callmebot.com/whatsapp.php";
    channels.push({
      id: "callmebot",
      label: "WhatsApp (CallMeBot)",
      target: mask(phone),
      async send(text) {
        const url = `${base}?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apiKey)}`;
        const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!response.ok) throw new Error(`CallMeBot a répondu ${response.status}`);
      },
    });
  }
  const hook = env.ALERT_WEBHOOK_URL?.trim();
  if (hook) {
    const token = env.ALERT_WEBHOOK_TOKEN?.trim();
    channels.push({
      id: "webhook",
      label: "Webhook",
      target: (() => {
        try {
          return new URL(hook).host;
        } catch {
          return "adresse invalide";
        }
      })(),
      async send(text, alerts) {
        const response = await fetch(hook, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ text, at: new Date().toISOString(), alerts: alerts.map((a) => ({ level: a.level, shop: a.shopName, text: a.text })) }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`Le webhook a répondu ${response.status}`);
      },
    });
  }
  return channels;
}

/** Sends on every channel; a failing channel never stops the others. */
export async function sendAll(channels: Channel[], text: string, alerts: AlertLike[] = []): Promise<SendResult[]> {
  return Promise.all(
    channels.map(async (channel): Promise<SendResult> => {
      try {
        await channel.send(text, alerts);
        return { channel: channel.label, ok: true };
      } catch (error) {
        return { channel: channel.label, ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }),
  );
}

/** Same alert, stable across days: "depuis 8 jours" and "depuis 9 jours" are one alert. */
export function alertKey(alert: Pick<AlertLike, "shopId" | "text">): string {
  return `${alert.shopId}|${alert.text.replace(/\d+/g, "#")}`;
}

export interface AlertRow {
  key: string;
  lastNotified: string | null;
  resolvedAt: string | null;
}

export interface Plan {
  fresh: AlertLike[];
  reminders: AlertLike[];
  resolved: string[];
}

/**
 * Decides what to say. A warning is announced once, reminded every `remindHours` while it lasts,
 * and announced as resolved when it goes away. Info-level alerts are never sent.
 */
export function planNotifications(active: AlertLike[], rows: AlertRow[], now: number, remindHours = 24): Plan {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const warnings = active.filter((alert) => alert.level === "warn");
  const activeKeys = new Set(warnings.map(alertKey));
  const fresh: AlertLike[] = [];
  const reminders: AlertLike[] = [];
  for (const alert of warnings) {
    const row = byKey.get(alertKey(alert));
    if (!row || row.resolvedAt) fresh.push(alert);
    else if (!row.lastNotified || now - new Date(row.lastNotified).getTime() >= remindHours * 3_600_000) reminders.push(alert);
  }
  const resolved = rows.filter((row) => !row.resolvedAt && !activeKeys.has(row.key)).map((row) => row.key);
  return { fresh, reminders, resolved };
}

/** True when `hour` (0-23) falls in the quiet window, which may wrap past midnight (22 → 7). */
export function inQuietHours(hour: number, from: number | null, to: number | null): boolean {
  if (from === null || to === null || from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export function quietWindow(env: NodeJS.ProcessEnv = process.env): { from: number | null; to: number | null } {
  const read = (value: string | undefined) => {
    const n = Number(value);
    return value?.trim() !== "" && value !== undefined && Number.isInteger(n) && n >= 0 && n <= 23 ? n : null;
  };
  return { from: read(env.ALERT_QUIET_FROM), to: read(env.ALERT_QUIET_TO) };
}

export function buildMessage(plan: { fresh: AlertLike[]; reminders: AlertLike[]; resolvedTexts: string[] }, consoleUrl: string): string {
  const lines: string[] = [];
  const line = (alert: AlertLike) => `• ${alert.shopName} : ${alert.text}`;
  if (plan.fresh.length) {
    lines.push(`⚠️ Boutik-Vinker — ${plan.fresh.length} nouvelle${plan.fresh.length > 1 ? "s" : ""} alerte${plan.fresh.length > 1 ? "s" : ""}`);
    lines.push(...plan.fresh.map(line));
  }
  if (plan.reminders.length) {
    lines.push(`🔁 Toujours en cours (${plan.reminders.length})`);
    lines.push(...plan.reminders.map(line));
  }
  if (plan.resolvedTexts.length) {
    lines.push(`✅ Résolu (${plan.resolvedTexts.length})`);
    lines.push(...plan.resolvedTexts.map((text) => `• ${text}`));
  }
  if (consoleUrl) lines.push(`Console : ${consoleUrl}`);
  return lines.join("\n");
}
