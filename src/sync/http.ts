import type { SyncOperation } from "../domain/types";
import type { PullResult, PushResult, SyncBackend } from "./backend";
import type { DeviceRole } from "./config";

/**
 * Talks to the sync server in server/ (Postgres). Each device proves itself with
 * its own key, sent in the JSON body. A POST with Content-Type text/plain is a
 * "simple" request and does not preflight.
 */

/** The server no longer accepts this device (revoked, or the key is unknown). */
export class AuthError extends Error {}

export interface DeviceInfo {
  id: string;
  name: string;
  role: DeviceRole;
  createdAt: string;
  lastSeen: string | null;
  revoked: boolean;
}

export function createHttpBackend(baseUrl: string, key: string): SyncBackend {
  return {
    push(operations: SyncOperation[]): Promise<PushResult> {
      return call(baseUrl, "/sync", { key, action: "push", operations });
    },
    pull(sinceSeq: number): Promise<PullResult> {
      return call(baseUrl, "/sync", { key, action: "pull", sinceSeq });
    },
  };
}

export function enroll(baseUrl: string, code: string, name: string): Promise<{ key: string; role: DeviceRole; shopName?: string }> {
  return call(baseUrl, "/enroll", { code, name });
}

export function createInvite(baseUrl: string, key: string, role: DeviceRole): Promise<{ code: string; expiresAt: string; appUrl?: string; serverUrl?: string }> {
  return call(baseUrl, "/invite", { key, role });
}

export function listDevices(baseUrl: string, key: string): Promise<{ currentId: string; devices: DeviceInfo[] }> {
  return call(baseUrl, "/devices", { key, action: "list" });
}

export function revokeDevice(baseUrl: string, key: string, id: string): Promise<{ revoked: boolean }> {
  return call(baseUrl, "/devices", { key, action: "revoke", id });
}

async function call<T>(baseUrl: string, path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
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
    throw new Error("Réponse inattendue du serveur. Vérifiez son adresse.");
  }
  if (response.status === 401 && path !== "/enroll") throw new AuthError(data.error || "Appareil non autorisé.");
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || "La synchronisation a été refusée.");
  }
  return data as T;
}
