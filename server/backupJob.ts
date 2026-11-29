import { backupDir, hoursSince, listBackups, runBackup, type BackupFile } from "./backup.ts";
import { recordError } from "./metrics.ts";

/** The scheduler's memory: one backup at a time, and what happened last. */
export const backupState: { running: boolean; lastError: string | null; lastErrorAt: string | null } = {
  running: false,
  lastError: null,
  lastErrorAt: null,
};

const DAY_HOURS = 24;

/** Backs up now, unless one is already running. Never throws: the outcome is in backupState. */
export async function triggerBackup(databaseUrl: string): Promise<{ ok: true; file: BackupFile } | { ok: false; error: string }> {
  if (backupState.running) return { ok: false, error: "Une sauvegarde est déjà en cours." };
  backupState.running = true;
  try {
    const file = await runBackup(databaseUrl);
    backupState.lastError = null;
    backupState.lastErrorAt = null;
    return { ok: true, file };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    backupState.lastError = message;
    backupState.lastErrorAt = new Date().toISOString();
    recordError("backup", message);
    console.error("Sauvegarde en échec :", message);
    return { ok: false, error: message };
  } finally {
    backupState.running = false;
  }
}

export function latestBackup(): BackupFile | null {
  return listBackups(backupDir())[0] ?? null;
}

/**
 * Checks every 15 minutes and backs up whenever the newest file is 24 h old (or missing).
 * It also catches up after the PC was off at the usual time. BACKUP_AUTO=0 turns it off.
 */
export function startBackupScheduler(databaseUrl: string): void {
  if (process.env.BACKUP_AUTO === "0") {
    console.log("Sauvegarde automatique désactivée (BACKUP_AUTO=0).");
    return;
  }
  const tick = () => {
    const age = hoursSince(latestBackup()?.at ?? null);
    if (age === null || age >= DAY_HOURS) void triggerBackup(databaseUrl);
  };
  setTimeout(tick, 20_000).unref();
  setInterval(tick, 15 * 60_000).unref();
  console.log(`Sauvegarde automatique : une par jour dans ${backupDir()}`);
}
