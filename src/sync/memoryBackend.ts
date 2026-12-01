import { compareOps } from "../domain/reduce";
import type { SyncOperation } from "../domain/types";
import type { PullResult, PushResult, SyncBackend } from "./backend";

interface Stored extends SyncOperation {
  seq: number;
}

/** In-memory journal used by tests and as the contract server/journal.ts follows. */
export function createMemoryBackend(options: { pullLimit?: number } = {}): SyncBackend & { all: () => Stored[]; pulls: () => number } {
  const ops: Stored[] = [];
  const limit = options.pullLimit ?? Number.POSITIVE_INFINITY;
  let pulls = 0;
  return {
    all: () => [...ops],
    pulls: () => pulls,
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
      pulls += 1;
      const end = ops[ops.length - 1]?.seq ?? 0;
      const operations = ops.filter((op) => op.seq > sinceSeq).slice(0, limit);
      const lastRead = operations[operations.length - 1]?.seq ?? 0;
      const hasMore = operations.length === limit && lastRead < end;
      return { operations, lastSeq: hasMore ? lastRead : end, hasMore };
    },
  };
}
