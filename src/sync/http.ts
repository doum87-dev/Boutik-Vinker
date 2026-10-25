import type { SyncOperation } from "../domain/types";
import type { PullResult, PushResult, SyncBackend } from "./backend";

/**
 * Talks to the sync server in server/ (Postgres). The URL ends in /sync/<token>;
 * the token is the only secret. A POST with Content-Type text/plain is a
 * "simple" request and does not preflight. The body is still JSON.
 */
export function createHttpBackend(url: string): SyncBackend {
  const endpoint = url.trim();
  return {
    push(operations: SyncOperation[]): Promise<PushResult> {
      return call(endpoint, { action: "push", operations });
    },
    pull(sinceSeq: number): Promise<PullResult> {
      return call(endpoint, { action: "pull", sinceSeq });
    },
  };
}

async function call<T>(url: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Impossible de joindre le serveur. Les données restent sur cet appareil.");
  }
  const text = await response.text();
  let data: { ok?: boolean; error?: string };
  try {
    data = JSON.parse(text) as { ok?: boolean; error?: string };
  } catch {
    throw new Error("Réponse inattendue du serveur. Vérifiez l'adresse (elle se termine par /sync/…).");
  }
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || "La synchronisation a été refusée.");
  }
  return data as T;
}
