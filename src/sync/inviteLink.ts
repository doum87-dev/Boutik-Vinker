import { getDeviceKey, getServerUrl } from "./config";
import { createInvite } from "./http";

export interface TillLink {
  link: string;
  expiresAt: string;
  /** The link points to this computer (localhost): a phone cannot open it. */
  local: boolean;
}

const LOCAL = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:|\/|$)/i;

/**
 * Builds the link a new device opens. The server says which public addresses to use
 * (tunnel or domain); without them it falls back to this page and this server.
 */
export function buildInviteLink(created: { code: string; appUrl?: string; serverUrl?: string }, sellerId?: string): { link: string; local: boolean } {
  const app = created.appUrl ? `${created.appUrl}/` : `${window.location.origin}${window.location.pathname}`;
  const server = created.serverUrl || getServerUrl();
  const hint = sellerId ? `&vendeur=${sellerId}` : "";
  return { link: `${app}?serveur=${encodeURIComponent(server)}&invite=${created.code}${hint}`, local: LOCAL.test(app) || LOCAL.test(server) };
}

/** A one-time link that installs the app (till or owner device) and opens straight on this person's PIN pad. */
export async function createTillLink(sellerId: string, role: "till" | "owner" = "till"): Promise<TillLink> {
  const created = await createInvite(getServerUrl(), getDeviceKey(), role);
  return { ...buildInviteLink(created, sellerId), expiresAt: created.expiresAt };
}

export const LOCAL_LINK_WARNING = "Ce lien pointe vers cet ordinateur (localhost) : un téléphone ne pourra pas l'ouvrir. Sur le PC du serveur, lancez : npm run server:public -- ADRESSE_APP ADRESSE_SERVEUR";

export function whatsappUrl(sellerName: string, link: string, owner = false): string {
  const text = `Bonjour ${sellerName}, voici ton accès ${owner ? "gérant" : "à la caisse"} Boutik-Vinker. Ouvre ce lien sur ton téléphone, puis installe l'application : ${link}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
