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
  /** The cursor to use next: the end of this page, or the end of the journal when it is the last page. */
  lastSeq: number;
  /** True when the journal holds more after `lastSeq`: ask again right away. Absent from servers that send everything at once. */
  hasMore?: boolean;
  role?: "owner" | "till";
}

/**
 * Remote journal. The Postgres sync server (server/) is the implementation; another
 * store can replace it without touching stock, sales or the UI.
 * Push must be idempotent on operation id. Pull returns the operations with seq > sinceSeq
 * (a page of them, with hasMore when more follow), including ones this device just pushed.
 */
export interface SyncBackend {
  push(operations: SyncOperation[]): Promise<PushResult>;
  pull(sinceSeq: number): Promise<PullResult>;
}
