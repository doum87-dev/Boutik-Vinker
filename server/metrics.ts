/**
 * Lightweight in-memory counters for the control tower's "Serveur" view.
 * They reset when the server restarts, which is also what the uptime shows.
 */

const startedAt = Date.now();
const KNOWN = new Set(["/", "/enroll", "/sync", "/invite", "/devices", "/admin"]);
const byPath = new Map<string, number>();
const byClass = { ok: 0, client: 0, server: 0 };
const errors: Array<{ at: string; path: string; message: string }> = [];
let throttled = 0;

export function recordRequest(path: string, status: number): void {
  const key = KNOWN.has(path) ? path : "autre";
  byPath.set(key, (byPath.get(key) ?? 0) + 1);
  if (status >= 500) byClass.server += 1;
  else if (status >= 400) byClass.client += 1;
  else byClass.ok += 1;
  if (status === 429) throttled += 1;
}

export function recordError(path: string, message: string): void {
  errors.unshift({ at: new Date().toISOString(), path, message: message.slice(0, 200) });
  if (errors.length > 20) errors.length = 20;
}

export function metricsSnapshot() {
  return {
    startedAt: new Date(startedAt).toISOString(),
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    requests: Object.fromEntries(byPath),
    classes: { ...byClass },
    throttled,
    errors: [...errors],
  };
}

/** The last `days` calendar days (UTC) ending today, with zeros where nothing happened. */
export function fillDays(rows: Array<{ day: string; sales: number; ops: number }>, today: string, days: number): Array<{ day: string; sales: number; ops: number }> {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const out: Array<{ day: string; sales: number; ops: number }> = [];
  const end = new Date(`${today}T00:00:00Z`).getTime();
  for (let index = days - 1; index >= 0; index--) {
    const day = new Date(end - index * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    out.push(byDay.get(day) ?? { day, sales: 0, ops: 0 });
  }
  return out;
}
