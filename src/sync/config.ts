import { createId } from "../domain/id";

const DEVICE_KEY = "boutik-vinker-device";
const SCRIPT_KEY = "boutik-vinker-script-url";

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

export function getScriptUrl(): string {
  return store().getItem(SCRIPT_KEY)?.trim() ?? "";
}

export function setScriptUrl(url: string): void {
  const trimmed = url.trim();
  if (!trimmed) store().removeItem(SCRIPT_KEY);
  else store().setItem(SCRIPT_KEY, trimmed);
}

export function captureScriptFromLocation(): void {
  if (typeof window === "undefined") return;
  const fromSearch = new URLSearchParams(window.location.search).get("script");
  const hashQuery = window.location.hash.includes("?") ? window.location.hash.slice(window.location.hash.indexOf("?") + 1) : "";
  const fromHash = new URLSearchParams(hashQuery).get("script");
  const script = fromSearch || fromHash;
  if (script) setScriptUrl(script);
}
