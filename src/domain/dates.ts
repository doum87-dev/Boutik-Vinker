/** Abidjan is UTC+0 all year (no daylight saving). Dashboard periods use that clock. */

export const ABIDJAN_TZ = "Africa/Abidjan";

export type Period = "today" | "week" | "month";

export function abidjanDateISO(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ABIDJAN_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function addCalendarDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

export function abidjanStamp(isoDate: string, time: string): string {
  return `${isoDate}T${time}.000Z`;
}

/** Inclusive start, exclusive end, as ISO timestamps comparable to createdAt. */
export function periodRange(period: Period, now = new Date()): { from: string; to: string } {
  const today = abidjanDateISO(now);
  if (period === "today") {
    return { from: `${today}T00:00:00.000Z`, to: `${addCalendarDays(today, 1)}T00:00:00.000Z` };
  }
  if (period === "week") {
    const [year, month, day] = today.split("-").map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day));
    const weekday = utc.getUTCDay();
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    const monday = addCalendarDays(today, mondayOffset);
    return { from: `${monday}T00:00:00.000Z`, to: `${addCalendarDays(monday, 7)}T00:00:00.000Z` };
  }
  const [year, month] = today.split("-").map(Number);
  const from = `${today.slice(0, 7)}-01`;
  const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  return { from: `${from}T00:00:00.000Z`, to: `${nextMonth}T00:00:00.000Z` };
}

export function formatLongDate(date = new Date()): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: ABIDJAN_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
}

export function formatShortDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: ABIDJAN_TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function greeting(date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: ABIDJAN_TZ,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(date),
  );
  if (hour < 12) return "Bonjour";
  if (hour < 18) return "Bon après-midi";
  return "Bonsoir";
}

export function inPeriod(createdAt: string, range: { from: string; to: string }): boolean {
  return createdAt >= range.from && createdAt < range.to;
}

export function daysUntil(isoDate: string, today = abidjanDateISO()): number {
  const [y1, m1, d1] = today.split("-").map(Number);
  const [y2, m2, d2] = isoDate.split("-").map(Number);
  const a = Date.UTC(y1, m1 - 1, d1);
  const b = Date.UTC(y2, m2 - 1, d2);
  return Math.round((b - a) / 86_400_000);
}

/** "2026-10-01" → "01/10/2026". The one date format used on screen. */
export function formatDateFr(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : isoDate;
}

/** "29/11/2026 14:05" — day, month, year, then the time, on the Abidjan clock. */
export function formatDateTimeFr(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: ABIDJAN_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`;
}

/**
 * The same stretch of the period before this one: yesterday up to the same hour, last week up to the same day,
 * last month up to the same day. Comparing a whole earlier period with a half-finished one would mislead.
 */
export function previousRange(period: Period, now = new Date()): { from: string; to: string } {
  const current = periodRange(period, now);
  const fromDate = current.from.slice(0, 10);
  let prevFrom: string;
  if (period === "today") prevFrom = addCalendarDays(fromDate, -1);
  else if (period === "week") prevFrom = addCalendarDays(fromDate, -7);
  else {
    const [year, month] = fromDate.split("-").map(Number);
    prevFrom = month === 1 ? `${year - 1}-12-01` : `${year}-${String(month - 1).padStart(2, "0")}-01`;
  }
  const from = `${prevFrom}T00:00:00.000Z`;
  const elapsed = Math.max(0, now.getTime() - Date.parse(current.from));
  const to = new Date(Math.min(Date.parse(from) + elapsed, Date.parse(current.from))).toISOString();
  return { from, to };
}

export function previousLabel(period: Period): string {
  return period === "today" ? "hier" : period === "week" ? "la semaine dernière" : "le mois dernier";
}
