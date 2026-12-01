import { compareOps } from "../domain/reduce";
import { rebuildProjections } from "../db/repository";
import { db } from "../db/db";
import type { SyncOperation } from "../domain/types";
import type { PullResult, SyncBackend } from "./backend";
import { setDeviceRole } from "./config";

const CHUNK = 40;
/** Safety net against a server that keeps saying "more" without moving the cursor. */
const MAX_PAGES = 5000;

/**
 * Sends what this device has not sent yet, then fetches what it has not seen, page after page (the server caps
 * each page), so a new till catches up in steps instead of one huge answer. The projections are rebuilt once at the end.
 * `onProgress` receives the number of operations fetched so far.
 */
export async function syncWithBackend(backend: SyncBackend, onProgress?: (received: number) => void): Promise<{ pushed: number; pulled: number; rejected: number }> {
  const pending = (await db.operations.filter((operation) => !operation.synced).toArray()).sort(compareOps);
  const cursorBefore = await readCursor();
  let pushed = 0;
  let rejected = 0;
  for (let index = 0; index < pending.length; index += CHUNK) {
    const chunk = pending.slice(index, index + CHUNK).map(strip);
    const result = await backend.push(chunk);
    await db.transaction("rw", db.operations, async () => {
      for (const item of result.results) {
        // The server refused it (for example a second owner): drop it here too.
        if (item.status === "rejected") {
          rejected++;
          await db.operations.delete(item.id);
        }
        else await db.operations.update(item.id, { synced: true, seq: item.seq });
      }
    });
    if (result.role) setDeviceRole(result.role);
    pushed += result.results.length;
  }
  let cursor = cursorBefore;
  let added = 0;
  let received = 0;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const pulled = await backend.pull(cursor);
      added += await applyPage(pulled);
      received += pulled.operations.length;
      onProgress?.(received);
      if (!pulled.hasMore || pulled.lastSeq <= cursor) break;
      cursor = pulled.lastSeq;
    }
  } finally {
    // Acknowledged operations of this device change nothing: the projections only need a refresh when another device's
    // operations arrived or the server refused some of ours. Done even if a later page failed, so what was stored shows.
    if (added > 0 || rejected > 0) await rebuildProjections();
  }
  return { pushed, pulled: received, rejected };
}

/** Stores one page and moves the cursor to its end, together. Returns how many operations were new to this device. */
async function applyPage(pulled: PullResult): Promise<number> {
  let added = 0;
  await db.transaction("rw", [db.operations, db.meta], async () => {
    const known = await db.operations.bulkGet(pulled.operations.map((operation) => operation.id));
    const fresh: Array<StoredOperationRow> = [];
    for (let index = 0; index < pulled.operations.length; index++) {
      const operation = pulled.operations[index];
      if (known[index]) await db.operations.update(operation.id, { synced: true, seq: operation.seq });
      else fresh.push({ ...operation, synced: true, seq: operation.seq });
    }
    if (fresh.length) await db.operations.bulkAdd(fresh);
    added = fresh.length;
    await db.meta.put({ key: "cursor", value: String(pulled.lastSeq) });
  });
  return added;
}

type StoredOperationRow = SyncOperation & { synced: boolean; seq: number };

async function readCursor(): Promise<number> {
  const row = await db.meta.get("cursor");
  return row ? Number(row.value) || 0 : 0;
}

function strip(operation: SyncOperation): SyncOperation {
  return {
    id: operation.id,
    type: operation.type,
    payload: operation.payload,
    createdAt: operation.createdAt,
    deviceId: operation.deviceId,
  };
}

export function pendingCount(operations: { synced: boolean }[]): number {
  return operations.filter((operation) => !operation.synced).length;
}
