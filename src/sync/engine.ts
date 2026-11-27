import { compareOps } from "../domain/reduce";
import { rebuildProjections } from "../db/repository";
import { db } from "../db/db";
import type { SyncOperation } from "../domain/types";
import type { SyncBackend } from "./backend";
import { setDeviceRole } from "./config";

const CHUNK = 40;

export async function syncWithBackend(backend: SyncBackend): Promise<{ pushed: number; pulled: number; rejected: number }> {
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
  const pulled = await backend.pull(cursorBefore);
  await db.transaction("rw", [db.operations, db.meta, db.products, db.sales, db.stockEntries, db.customers, db.repayments, db.sellers, db.settings, db.lots], async () => {
    for (const operation of pulled.operations) {
      const existing = await db.operations.get(operation.id);
      if (existing) await db.operations.update(operation.id, { synced: true, seq: operation.seq });
      else await db.operations.add({ ...operation, synced: true, seq: operation.seq });
    }
    await db.meta.put({ key: "cursor", value: String(pulled.lastSeq) });
  });
  await rebuildProjections();
  return { pushed, pulled: pulled.operations.length, rejected };
}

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
