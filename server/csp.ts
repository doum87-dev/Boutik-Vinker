import { createHash } from "node:crypto";

/**
 * Content-Security-Policy for the administration page, which carries its own inline script and styles.
 * The script is allowed by its hash, not by 'unsafe-inline': an injected script would not match it.
 * Styles keep 'unsafe-inline' (the page uses style attributes); they cannot run code.
 * If the page ever gains an external script or an inline event handler, admin.test.ts fails.
 */
export function adminCsp(html: string): string {
  const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((match) => `'sha256-${createHash("sha256").update(match[1]).digest("base64")}'`);
  return [
    "default-src 'none'",
    `script-src ${hashes.length ? hashes.join(" ") : "'none'"}`,
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}
