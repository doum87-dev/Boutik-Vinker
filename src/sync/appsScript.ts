import type { SyncOperation } from "../domain/types";
import type { PullResult, PushResult, SyncBackend } from "./backend";

/**
 * Google Apps Script web apps reject CORS preflight. A POST with
 * Content-Type text/plain is a "simple" request and does not preflight.
 * The body is still JSON. Deploy the script as a web app, access "Anyone".
 */
export function createAppsScriptBackend(url: string): SyncBackend {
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
      redirect: "follow",
    });
  } catch {
    throw new Error("Impossible de joindre Google Sheets. Les données restent sur cet appareil.");
  }
  const text = await response.text();
  let data: { ok?: boolean; error?: string };
  try {
    data = JSON.parse(text) as { ok?: boolean; error?: string };
  } catch {
    throw new Error("Réponse inattendue du script Google. Vérifiez l'URL de déploiement (/exec).");
  }
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || "La synchronisation a été refusée.");
  }
  return data as T;
}
