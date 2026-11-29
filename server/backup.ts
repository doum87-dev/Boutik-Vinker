import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Nightly backups of the whole database with pg_dump (custom format: compressed, restorable
 * with pg_restore). Files are named boutik-YYYYMMDD-HHMMSS.dump and the oldest are removed.
 */

export interface BackupFile {
  name: string;
  sizeBytes: number;
  at: string;
}

export const BACKUP_PREFIX = "boutik-";
export const BACKUP_EXT = ".dump";

export function backupDir(): string {
  const configured = process.env.BACKUP_DIR?.trim();
  return configured || fileURLToPath(new URL("../backups", import.meta.url));
}

export function keepCount(): number {
  const value = Number(process.env.BACKUP_KEEP);
  return Number.isInteger(value) && value >= 1 ? value : 14;
}

/** boutik-20261129-021500.dump, in UTC so the name sorts like the date. */
export function backupName(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${BACKUP_PREFIX}${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}-${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}${BACKUP_EXT}`;
}

/** The oldest files beyond `keep`, from a list of names (pure, so it can be tested). */
export function backupsToDelete(names: string[], keep: number): string[] {
  return names
    .filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith(BACKUP_EXT))
    .sort()
    .slice(0, Math.max(0, names.filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith(BACKUP_EXT)).length - keep));
}

export function listBackups(dir: string = backupDir()): BackupFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith(BACKUP_EXT))
    .map((name) => {
      const stat = statSync(join(dir, name));
      return { name, sizeBytes: stat.size, at: stat.mtime.toISOString() };
    })
    .sort((a, b) => (a.name < b.name ? 1 : -1));
}

/** Where pg_dump / pg_restore live: PG_BIN, the usual Windows folders, then the PATH. */
export function pgTool(tool: "pg_dump" | "pg_restore"): string {
  const exe = process.platform === "win32" ? `${tool}.exe` : tool;
  const candidates: string[] = [];
  if (process.env.PG_BIN) candidates.push(join(process.env.PG_BIN, exe));
  if (process.platform === "win32") {
    for (const root of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]) {
      if (!root) continue;
      const base = join(root, "PostgreSQL");
      if (!existsSync(base)) continue;
      for (const version of readdirSync(base).sort().reverse()) candidates.push(join(base, version, "bin", exe));
    }
  }
  return candidates.find((path) => existsSync(path)) ?? exe;
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, windowsHide: true });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", (error) => reject(new Error(`${command} est introuvable ou n'a pas pu démarrer (${error.message}). Indiquez PG_BIN dans server/.env.`)));
    child.on("close", (code) => (code === 0 ? resolve(output) : reject(new Error(`${command} a échoué (code ${code}) : ${output.trim().slice(-300)}`))));
  });
}

/**
 * Dumps the database into `dir`, checks that the file can be read back, and prunes old files.
 * The password goes through PGPASSWORD, never on the command line.
 */
export async function runBackup(databaseUrl: string, dir: string = backupDir(), keep: number = keepCount(), now: Date = new Date()): Promise<BackupFile> {
  mkdirSync(dir, { recursive: true });
  const url = new URL(databaseUrl);
  const file = join(dir, backupName(now));
  const env = { ...process.env, PGPASSWORD: decodeURIComponent(url.password) };
  const args = [
    "--format=custom",
    "--no-owner",
    `--host=${url.hostname}`,
    `--port=${url.port || "5432"}`,
    `--username=${decodeURIComponent(url.username)}`,
    `--dbname=${url.pathname.slice(1)}`,
    `--file=${file}`,
  ];
  try {
    await run(pgTool("pg_dump"), args, env);
    // A dump that cannot be listed would be useless on the day it is needed.
    const listing = await run(pgTool("pg_restore"), ["--list", file], env);
    if (!/TABLE DATA .* operations/.test(listing)) throw new Error("La sauvegarde ne contient pas la table des opérations.");
  } catch (error) {
    if (existsSync(file)) unlinkSync(file);
    throw error;
  }
  for (const name of backupsToDelete(readdirSync(dir), keep)) unlinkSync(join(dir, name));
  const stat = statSync(file);
  return { name: backupName(now), sizeBytes: stat.size, at: stat.mtime.toISOString() };
}

export function hoursSince(iso: string | null, now: number = Date.now()): number | null {
  return iso ? (now - new Date(iso).getTime()) / 3_600_000 : null;
}

export interface ServerAlert {
  level: "warn" | "info";
  shopId: "";
  shopName: "Serveur";
  text: string;
}

/** Alerts about the backups themselves: missing, too old, or the last attempt failed. */
export function backupAlerts(lastAt: string | null, lastError: string | null, now: number = Date.now()): ServerAlert[] {
  const alerts: ServerAlert[] = [];
  const add = (text: string) => alerts.push({ level: "warn", shopId: "", shopName: "Serveur", text });
  const age = hoursSince(lastAt, now);
  if (age === null) add("Aucune sauvegarde de la base n'existe encore.");
  else if (age > 26) add(`Aucune sauvegarde depuis ${Math.floor(age)} heures.`);
  if (lastError) add(`La dernière sauvegarde a échoué : ${lastError.slice(0, 120)}`);
  return alerts;
}
