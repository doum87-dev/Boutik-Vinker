/** The shop logo is kept in localStorage as well, so the opening screen can show it before the database is read. */
const KEY = "boutik-logo";

export function readCachedLogo(): string | undefined {
  try {
    return localStorage.getItem(KEY) || undefined;
  } catch {
    return undefined;
  }
}

export function cacheLogo(logo: string | undefined): void {
  try {
    if (logo) localStorage.setItem(KEY, logo);
    else localStorage.removeItem(KEY);
  } catch {
    // Private window or full storage: the logo just appears a moment later.
  }
}
