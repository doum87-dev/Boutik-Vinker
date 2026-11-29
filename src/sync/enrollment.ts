import { deviceLabel, getDeviceKey, getPendingInvite, getServerUrl, setDeviceKey, setDeviceRole, setPendingInvite, setShopName } from "./config";
import { db } from "../db/db";
import { enroll } from "./http";
import { needsInstallFirst } from "./installFirst";

/**
 * An invitation link carries a one-time code. Swap it for this device's own key
 * as soon as the app opens, so a device that already holds the shop is connected too.
 * The code is kept only when the server could not be reached, so it can be retried.
 */
export async function enrollPendingInvite(): Promise<void> {
  const code = getPendingInvite();
  const url = getServerUrl();
  if (!code || !url || getDeviceKey()) return;
  if (needsInstallFirst()) return; // iPhone: install first, the invitation is spent in the installed app
  try {
    const enrolled = await enroll(url, code, deviceLabel());
    setDeviceKey(enrolled.key);
    setDeviceRole(enrolled.role);
    setShopName(enrolled.shopName ?? "");
    setPendingInvite("");
    // A new key means a new connection: pull the whole journal again rather than trust an old cursor.
    await db.meta.delete("cursor");
  } catch (caught) {
    const offline = caught instanceof Error && caught.message.startsWith("Impossible de joindre");
    if (!offline) setPendingInvite("");
  }
}
