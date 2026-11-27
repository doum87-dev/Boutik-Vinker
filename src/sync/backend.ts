import type { SyncOperation } from "../domain/types";

export interface PushResultItem {
  id: string;
  status: "applied" | "duplicate" | "rejected";
  seq: number;
}

export interface PushResult {
  results: PushResultItem[];
  /** Type of this device on the server, so the app can explain a refusal. */
  role?: "owner" | "till";
}

export interface PullResult {
  operations: Array<SyncOperation & { seq: number }>;
  lastSeq: number;
  role?: "owner" | "till";
}

/**
 * Remote journal. The Postgres sync server (server/) is the implementation; another
 * store can replace it without touching stock, sales or the UI.
 * Push must be idempotent on operation id. Pull returns every operation
 * with seq > sinceSeq, including ones this device just pushed.
 */
export interface SyncBackend {
  push(operations: SyncOperation[]): Promise<PushResult>;
  pull(sinceSeq: number): Promise<PullResult>;
}
