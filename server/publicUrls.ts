import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/**
 * The addresses phones can reach (tunnel or domain), used to build invitation links.
 * Read at every request from the public file (so a new address needs no restart),
 * then from APP_URL / PUBLIC_SERVER_URL in the environment.
 *
 * The file is server/public.json, or PUBLIC_FILE when set (a volume, when running in a container).
 */
export interface PublicUrls {
  appUrl: string;
  serverUrl: string;
}

/** Resolved on each call: PUBLIC_FILE may come from server/.env, which loads after the imports. */
export function publicFile(): URL {
  const configured = process.env.PUBLIC_FILE?.trim();
  return configured ? pathToFileURL(configured) : new URL("./public.json", import.meta.url);
}

const clean = (value: unknown): string => (typeof value === "string" ? value.trim().replace(/\/+$/, "") : "");

export function publicUrls(): PublicUrls {
  let file: Record<string, unknown> = {};
  const path = publicFile();
  if (existsSync(path)) {
    try {
      file = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    } catch {
      file = {};
    }
  }
  return {
    appUrl: clean(file.appUrl) || clean(process.env.APP_URL),
    serverUrl: clean(file.serverUrl) || clean(process.env.PUBLIC_SERVER_URL),
  };
}
