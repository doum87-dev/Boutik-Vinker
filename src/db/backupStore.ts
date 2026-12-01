import { buildBackup, type Backup } from "../domain/backup";
import { db } from "./db";
import { importOperations } from "./repository";

/** Every operation of this device, as a backup. */
export async function exportBackup(now: Date = new Date()): Promise<Backup> {
  const [operations, settings] = await Promise.all([db.operations.toArray(), db.settings.get("main")]);
  return buildBackup(operations, settings?.storeName ?? "", now);
}

export async function knownOperationIds(): Promise<Set<string>> {
  return new Set((await db.operations.toCollection().primaryKeys()) as string[]);
}

/**
 * Adds to this device what the backup has and it does not. Operations already here (same id) are left alone,
 * so restoring twice, or restoring an older file onto a device that kept working, never duplicates anything.
 */
export async function restoreBackup(backup: Backup): Promise<{ added: number }> {
  const known = await knownOperationIds();
  const fresh = backup.operations.filter((item) => !known.has(item.id));
  if (fresh.length) await importOperations(fresh);
  return { added: fresh.length };
}
