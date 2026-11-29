import { existsSync, readFileSync } from "node:fs";

/**
 * The addresses phones can reach (tunnel or domain), used to build invitation links.
 * Read at every request from server/public.json (so a new tunnel address needs no restart),
 * then from APP_URL / PUBLIC_SERVER_URL in server/.env.
 */
export interface PublicUrls {
  appUrl: string;
  serverUrl: string;
}

export const PUBLIC_FILE = new URL("./public.json", import.meta.url);

const clean = (value: unknown): string => (typeof value === "string" ? value.trim().replace(/\/+$/, "") : "");

export function publicUrls(): PublicUrls {
  let file: Record<string, unknown> = {};
  if (existsSync(PUBLIC_FILE)) {
    try {
      file = JSON.parse(readFileSync(PUBLIC_FILE, "utf8")) as Record<string, unknown>;
    } catch {
      file = {};
    }
  }
  return {
    appUrl: clean(file.appUrl) || clean(process.env.APP_URL),
    serverUrl: clean(file.serverUrl) || clean(process.env.PUBLIC_SERVER_URL),
  };
}
