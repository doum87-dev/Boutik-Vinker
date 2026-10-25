import { createId } from "../domain/id";

const DEVICE_KEY = "boutik-vinker-device";
const SERVER_KEY = "boutik-vinker-server-url";

const memory = new Map<string, string>();

function store(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  if (typeof localStorage !== "undefined") return localStorage;
  return {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => {
      memory.set(key, value);
    },
    removeItem: (key) => {
      memory.delete(key);
    },
  };
}

export function getDeviceId(): string {
  const current = store().getItem(DEVICE_KEY);
  if (current) return current;
  const created = createId();
  store().setItem(DEVICE_KEY, created);
  return created;
}

export function getServerUrl(): string {
  return store().getItem(SERVER_KEY)?.trim() ?? "";
}

export function setServerUrl(url: string): void {
  const trimmed = url.trim();
  if (!trimmed) store().removeItem(SERVER_KEY);
  else store().setItem(SERVER_KEY, trimmed);
}

export function captureServerFromLocation(): void {
  if (typeof window === "undefined") return;
  const fromSearch = new URLSearchParams(window.location.search).get("serveur");
  const hashQuery = window.location.hash.includes("?") ? window.location.hash.slice(window.location.hash.indexOf("?") + 1) : "";
  const fromHash = new URLSearchParams(hashQuery).get("serveur");
  const server = fromSearch || fromHash;
  if (server) setServerUrl(server);
}
