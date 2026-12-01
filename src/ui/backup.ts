import { backupFileName, type Backup } from "../domain/backup";
import { exportBackup } from "../db/backupStore";
import { markBackupDone } from "../sync/backupState";
import { downloadFile } from "./download";
import { type FolderWrite, savedFolderName, writeToFolder } from "./fileAccess";

export interface BackupDeps {
  build: () => Promise<Backup>;
  savedFolder: () => Promise<string | null>;
  writeToFolder: (fileName: string, text: string, interactive: boolean) => Promise<FolderWrite>;
  download: (fileName: string, text: string) => void;
  mark: () => void;
}

export type BackupOutcome =
  | { kind: "folder"; folder: string; fileName: string; operations: number }
  | { kind: "download"; fileName: string; operations: number }
  /** Nothing could be done without a click: the banner stays and asks. */
  | { kind: "needs-click" };

/**
 * One backup. Not triggered by a click (`interactive` false), it can only use a folder whose permission is still
 * granted; with a click, it renews that permission, and falls back to a download when there is no usable folder.
 * Only a backup that really reached a file counts as done.
 */
export async function performBackup(deps: BackupDeps, interactive: boolean): Promise<BackupOutcome> {
  const backup = await deps.build();
  const text = JSON.stringify(backup);
  const fileName = backupFileName(backup.shopName, new Date(backup.exportedAt));
  const folder = await deps.savedFolder();
  if (folder) {
    const written = await deps.writeToFolder(fileName, text, interactive);
    if (written === "written") {
      deps.mark();
      return { kind: "folder", folder, fileName, operations: backup.operations.length };
    }
  }
  if (!interactive) return { kind: "needs-click" };
  deps.download(fileName, text);
  deps.mark();
  return { kind: "download", fileName, operations: backup.operations.length };
}

export function runBackup(interactive: boolean): Promise<BackupOutcome> {
  return performBackup(
    {
      build: () => exportBackup(),
      savedFolder: savedFolderName,
      writeToFolder,
      download: (fileName, text) => downloadFile(fileName, text, "application/json"),
      mark: () => markBackupDone(),
    },
    interactive,
  );
}

export function outcomeMessage(outcome: BackupOutcome): string {
  if (outcome.kind === "folder") return `Sauvegarde enregistrée dans le dossier « ${outcome.folder} » (${outcome.fileName}).`;
  if (outcome.kind === "download") return `Sauvegarde téléchargée : ${outcome.fileName}. Rangez-la ailleurs que sur cet appareil (clé USB, Drive…).`;
  return "La sauvegarde automatique a besoin d'un clic.";
}
