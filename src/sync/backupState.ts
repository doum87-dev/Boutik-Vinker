/** What this device remembers about its backups. A browser that blocks storage simply never remembers: it is reminded each time. */
const LAST_KEY = "boutik-vinker-backup-last";
const FIRST_KEY = "boutik-vinker-backup-first-seen";
const SNOOZE_KEY = "boutik-vinker-backup-snooze";
const DAY_MS = 86_400_000;

function read(key: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  } catch {
    /* not remembered */
  }
}

export function getLastBackup(): string | null {
  return read(LAST_KEY);
}

export function markBackupDone(now: Date = new Date()): void {
  write(LAST_KEY, now.toISOString());
  write(SNOOZE_KEY, "0");
}

/** The first time this device asked: the reminder clock starts there when no backup was ever made. */
export function getFirstSeen(now: number = Date.now()): number {
  const stored = Number(read(FIRST_KEY));
  if (Number.isFinite(stored) && stored > 0) return stored;
  write(FIRST_KEY, String(now));
  return now;
}

export function getSnoozeUntil(): number {
  const stored = Number(read(SNOOZE_KEY));
  return Number.isFinite(stored) ? stored : 0;
}

/** "Later": no reminder for a day. */
export function snoozeBackup(now: number = Date.now()): void {
  write(SNOOZE_KEY, String(now + DAY_MS));
}
