/**
 * Saving a backup into a folder chosen once, where the browser allows it (Chrome and Edge on a computer).
 * Everywhere else, a backup is a normal download. A web page can never write to the disk unattended without a
 * folder the owner picked and the browser still lets it use: when permission has lapsed, one click renews it.
 */

interface WritableFile {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}
interface FolderHandle {
  name: string;
  queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
  getFileHandle(name: string, options: { create: boolean }): Promise<{ createWritable(): Promise<WritableFile> }>;
}

const DB_NAME = "boutik-vinker-files";
const STORE = "handles";
const KEY = "backup-folder";

export function folderBackupSupported(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window && typeof indexedDB !== "undefined";
}

function openFiles(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readHandle(): Promise<FolderHandle | null> {
  try {
    const database = await openFiles();
    return await new Promise((resolve) => {
      const request = database.transaction(STORE).objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve((request.result as FolderHandle | undefined) ?? null);
      request.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function storeHandle(handle: FolderHandle | null): Promise<void> {
  const database = await openFiles();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE, "readwrite");
    if (handle) transaction.objectStore(STORE).put(handle, KEY);
    else transaction.objectStore(STORE).delete(KEY);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function savedFolderName(): Promise<string | null> {
  return (await readHandle())?.name ?? null;
}

/** Opens the browser's folder picker (needs a click). Returns the folder's name, or null if the owner cancelled. */
export async function chooseBackupFolder(): Promise<string | null> {
  try {
    const picker = (window as unknown as { showDirectoryPicker: (options: { id: string; mode: "readwrite" }) => Promise<FolderHandle> }).showDirectoryPicker;
    const handle = await picker.call(window, { id: "boutik-sauvegarde", mode: "readwrite" });
    await storeHandle(handle);
    return handle.name;
  } catch {
    return null;
  }
}

export async function forgetBackupFolder(): Promise<void> {
  await storeHandle(null).catch(() => undefined);
}

export type FolderWrite = "written" | "needs-permission" | "failed";

/** Writes the file into the saved folder. Without a click (`interactive` false) it only writes if permission is still granted. */
export async function writeToFolder(fileName: string, text: string, interactive: boolean): Promise<FolderWrite> {
  const handle = await readHandle();
  if (!handle) return "failed";
  try {
    let permission = await handle.queryPermission({ mode: "readwrite" });
    if (permission !== "granted" && interactive) permission = await handle.requestPermission({ mode: "readwrite" });
    if (permission !== "granted") return "needs-permission";
    const file = await handle.getFileHandle(fileName, { create: true });
    const writable = await file.createWritable();
    await writable.write(text);
    await writable.close();
    return "written";
  } catch {
    // The folder was deleted or moved, or the disk is full.
    return "failed";
  }
}
