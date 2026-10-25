import { compareOps } from "../domain/reduce";
import type { SyncOperation } from "../domain/types";
import type { PullResult, PushResult, SyncBackend } from "./backend";

interface Stored extends SyncOperation {
  seq: number;
}

/** In-memory journal used by tests and as the contract server/journal.ts follows. */
export function createMemoryBackend(): SyncBackend & { all: () => Stored[] } {
  const ops: Stored[] = [];
  return {
    all: () => [...ops],
    async push(batch: SyncOperation[]): Promise<PushResult> {
      const results: PushResult["results"] = [];
      const ordered = [...batch].sort(compareOps);
      for (const op of ordered) {
        const existing = ops.find((item) => item.id === op.id);
        if (existing) {
          results.push({ id: op.id, status: "duplicate", seq: existing.seq });
          continue;
        }
        const seq = (ops[ops.length - 1]?.seq ?? 0) + 1;
        ops.push({ ...op, seq });
        results.push({ id: op.id, status: "applied", seq });
      }
      return { results };
    },
    async pull(sinceSeq: number): Promise<PullResult> {
      const operations = ops.filter((op) => op.seq > sinceSeq);
      return { operations, lastSeq: ops[ops.length - 1]?.seq ?? 0 };
    },
  };
}
