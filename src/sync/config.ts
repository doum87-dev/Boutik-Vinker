import { createId } from "../domain/id";

const DEVICE_KEY = "boutik-vinker-device";
const SERVER_KEY = "boutik-vinker-server-url";
const AUTH_KEY = "boutik-vinker-device-key";
const ROLE_KEY = "boutik-vinker-device-role";
const INVITE_KEY = "boutik-vinker-invite";
const SELLER_HINT_KEY = "boutik-vinker-seller-hint";
const SHOP_NAME_KEY = "boutik-vinker-shop-name";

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

/** The server's base address. A legacy ".../sync/<token>" link is cut back to its base. */
export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/sync\/.*$/, "").replace(/\/+$/, "");
  return /^https?:\/\//i.test(trimmed) ? trimmed : "";
}

export function getServerUrl(): string {
  return normalizeServerUrl(store().getItem(SERVER_KEY) ?? "");
}

export function setServerUrl(url: string): void {
  const normalized = normalizeServerUrl(url);
  if (!normalized) store().removeItem(SERVER_KEY);
  else store().setItem(SERVER_KEY, normalized);
}

/** This device's own key, swapped for a one-time invitation code. */
export function getDeviceKey(): string {
  return store().getItem(AUTH_KEY) ?? "";
}

export function setDeviceKey(key: string): void {
  if (key) store().setItem(AUTH_KEY, key);
  else store().removeItem(AUTH_KEY);
}

export type DeviceRole = "owner" | "till";

export function getDeviceRole(): DeviceRole | null {
  const role = store().getItem(ROLE_KEY);
  return role === "owner" || role === "till" ? role : null;
}

export function setDeviceRole(role: DeviceRole | null): void {
  if (role) store().setItem(ROLE_KEY, role);
  else store().removeItem(ROLE_KEY);
}

export function isConnected(): boolean {
  return Boolean(getServerUrl() && getDeviceKey());
}

export function getPendingInvite(): string {
  return store().getItem(INVITE_KEY) ?? "";
}

export function setPendingInvite(code: string): void {
  if (code) store().setItem(INVITE_KEY, code);
  else store().removeItem(INVITE_KEY);
}

/** The seller the invitation was made for, so the till opens straight on their PIN pad. */
export function getSellerHint(): string {
  return store().getItem(SELLER_HINT_KEY) ?? "";
}

export function setSellerHint(id: string): void {
  if (id) store().setItem(SELLER_HINT_KEY, id);
  else store().removeItem(SELLER_HINT_KEY);
}

/** The shop name the server gave at enrolment, to prefill a brand-new shop. */
export function getShopName(): string {
  return store().getItem(SHOP_NAME_KEY) ?? "";
}

export function setShopName(name: string): void {
  if (name) store().setItem(SHOP_NAME_KEY, name);
  else store().removeItem(SHOP_NAME_KEY);
}

/** Forgets the connection (not the shop data on this device). */
export function disconnect(): void {
  setDeviceKey("");
  setDeviceRole(null);
  setPendingInvite("");
}

/** A short label so the owner recognises the device in the list. */
export function deviceLabel(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const system = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Appareil";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /Firefox\//.test(ua) ? "Firefox" : "";
  return browser ? `${system} · ${browser}` : system;
}

/** Extracts the server and the code from a pasted invitation link (or a bare code). */
export function parseInviteLink(raw: string): { server: string; code: string; seller: string } {
  const text = raw.trim();
  const match = text.match(/https?:\/\/\S+/i);
  if (!match) return { server: "", code: text, seller: "" };
  try {
    const url = new URL(match[0]);
    const hashQuery = url.hash.includes("?") ? url.hash.slice(url.hash.indexOf("?") + 1) : "";
    const params = [url.searchParams, new URLSearchParams(hashQuery)];
    const read = (name: string) => params.map((item) => item.get(name)).find(Boolean) ?? "";
    return { server: normalizeServerUrl(read("serveur")), code: read("invite"), seller: read("vendeur") };
  } catch {
    return { server: "", code: "", seller: "" };
  }
}

/** Reads ?serveur= and ?invite= from the opened link, keeps them, and removes them from the address bar. */
/**
 * `keepUrl` leaves the parameters in the address bar: on iPhone, "Sur l'écran d'accueil" remembers
 * the page address, so the installed app opens with the invitation and joins by itself.
 */
export function captureServerFromLocation(keepUrl = false): void {
  if (typeof window === "undefined") return;
  const hashQuery = window.location.hash.includes("?") ? window.location.hash.slice(window.location.hash.indexOf("?") + 1) : "";
  const params = [new URLSearchParams(window.location.search), new URLSearchParams(hashQuery)];
  const read = (name: string) => params.map((item) => item.get(name)).find(Boolean) ?? "";
  const server = read("serveur");
  const invite = read("invite");
  const seller = read("vendeur");
  if (!server && !invite) return;
  if (seller) setSellerHint(seller);
  if (server) {
    const url = normalizeServerUrl(server);
    if (url && url !== getServerUrl()) disconnect();
    setServerUrl(server);
  }
  if (invite) setPendingInvite(invite);
  if (keepUrl) return;
  const hash = window.location.hash.split("?")[0];
  window.history.replaceState(null, "", window.location.pathname + hash);
}
