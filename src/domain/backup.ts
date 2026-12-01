import type { OperationType, SyncOperation } from "./types";

/**
 * A backup is the whole operation log in one JSON file. Everything else (stock, sales, costs, sellers) is
 * recalculated from it, so restoring the file rebuilds the shop exactly, and restoring it twice changes nothing
 * (an operation already present, same id, is skipped).
 *
 * The file holds purchase prices and the sellers' protected codes: it is as sensitive as the app itself.
 */
export const BACKUP_FORMAT = "boutik-vinker-backup";
export const BACKUP_VERSION = 1;
/** Local-only devices are asked to save at least this often. */
export const BACKUP_EVERY_DAYS = 7;
const DAY_MS = 86_400_000;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  shopName: string;
  operations: SyncOperation[];
}

// A record, so adding an operation type without teaching the backup about it does not compile.
const KNOWN_TYPES: Record<OperationType, true> = {
  "settings.upsert": true,
  "seller.upsert": true,
  "product.upsert": true,
  "customer.upsert": true,
  "stock.entry": true,
  "stock.cost": true,
  "stock.adjustment": true,
  "day.close": true,
  "supplier.upsert": true,
  "sale.create": true,
  "sale.void": true,
  "repayment.create": true,
  "ledger.create": true,
  "ledger.void": true,
};

export function buildBackup(operations: SyncOperation[], shopName: string, now: Date = new Date()): Backup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    shopName,
    // Only what defines an operation: whether it was synced, and its server number, mean nothing on another device.
    operations: operations.map((item) => ({ id: item.id, type: item.type, payload: item.payload, createdAt: item.createdAt, deviceId: item.deviceId ?? "" })),
  };
}

export function backupFileName(shopName: string, now: Date = new Date()): string {
  const slug = shopName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30);
  return `boutik-sauvegarde-${slug || "boutique"}-${now.toISOString().slice(0, 10)}.json`;
}

export type ParsedBackup = { ok: true; backup: Backup } | { ok: false; error: string };

/** Reads a backup file. Anything doubtful is refused with a sentence the owner can act on, before anything is written. */
export function parseBackup(text: string): ParsedBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "Ce fichier n'est pas une sauvegarde Boutik-Vinker (il est illisible)." };
  }
  if (!data || typeof data !== "object" || (data as { format?: unknown }).format !== BACKUP_FORMAT) {
    return { ok: false, error: "Ce fichier n'est pas une sauvegarde Boutik-Vinker." };
  }
  const record = data as { version?: unknown; exportedAt?: unknown; shopName?: unknown; operations?: unknown };
  if (typeof record.version !== "number" || record.version > BACKUP_VERSION) {
    return { ok: false, error: "Cette sauvegarde vient d'une version plus récente de l'application. Mettez l'application à jour, puis réessayez." };
  }
  if (!Array.isArray(record.operations)) return { ok: false, error: "La sauvegarde ne contient pas d'opérations." };

  const seen = new Set<string>();
  const operations: SyncOperation[] = [];
  for (const [index, raw] of record.operations.entries()) {
    const item = raw as Partial<SyncOperation> | null;
    const where = `opération n° ${index + 1}`;
    if (!item || typeof item !== "object") return { ok: false, error: `La sauvegarde est abîmée (${where}).` };
    if (typeof item.id !== "string" || !item.id) return { ok: false, error: `La sauvegarde est abîmée (${where} sans identifiant).` };
    if (typeof item.type !== "string" || !(item.type in KNOWN_TYPES)) return { ok: false, error: `La sauvegarde contient un type d'opération inconnu (${where}).` };
    if (typeof item.createdAt !== "string" || Number.isNaN(Date.parse(item.createdAt))) return { ok: false, error: `La sauvegarde est abîmée (${where} sans date valide).` };
    if (item.payload === null || typeof item.payload !== "object") return { ok: false, error: `La sauvegarde est abîmée (${where} sans contenu).` };
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    operations.push({ id: item.id, type: item.type as OperationType, payload: item.payload, createdAt: item.createdAt, deviceId: typeof item.deviceId === "string" ? item.deviceId : "" });
  }
  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: record.version,
      exportedAt: typeof record.exportedAt === "string" ? record.exportedAt : "",
      shopName: typeof record.shopName === "string" ? record.shopName : "",
      operations,
    },
  };
}

export interface BackupSummary {
  total: number;
  /** Not on this device yet: what a restore would add. */
  fresh: number;
  sales: number;
  products: number;
  from: string | null;
  to: string | null;
}

export function describeBackup(backup: Backup, knownIds: Set<string>): BackupSummary {
  let from: string | null = null;
  let to: string | null = null;
  let sales = 0;
  const products = new Set<string>();
  for (const item of backup.operations) {
    if (from === null || item.createdAt < from) from = item.createdAt;
    if (to === null || item.createdAt > to) to = item.createdAt;
    if (item.type === "sale.create") sales += 1;
    if (item.type === "product.upsert") products.add((item.payload as { id?: string }).id ?? item.id);
  }
  return { total: backup.operations.length, fresh: backup.operations.filter((item) => !knownIds.has(item.id)).length, sales, products: products.size, from, to };
}

/**
 * Whether a local-only device is overdue for a backup. The clock starts at the last backup, or at the first time the
 * device was seen if it never saved; "later" pushes the reminder back by a day.
 */
export function backupDue(now: number, lastBackupAt: string | null, firstSeenAt: number, snoozeUntil: number): boolean {
  if (now < snoozeUntil) return false;
  const last = lastBackupAt ? Date.parse(lastBackupAt) : NaN;
  const since = Number.isNaN(last) ? firstSeenAt : last;
  return now - since >= BACKUP_EVERY_DAYS * DAY_MS;
}

export function backupAgeLabel(now: number, lastBackupAt: string | null): string {
  const last = lastBackupAt ? Date.parse(lastBackupAt) : NaN;
  if (Number.isNaN(last)) return "jamais";
  const days = Math.floor((now - last) / DAY_MS);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return "hier";
  return `il y a ${days} jours`;
}
