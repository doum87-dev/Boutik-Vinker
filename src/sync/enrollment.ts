import { deviceLabel, getDeviceKey, getPendingInvite, getServerUrl, setDeviceKey, setDeviceRole, setPendingInvite } from "./config";
import { enroll } from "./http";

/**
 * An invitation link carries a one-time code. Swap it for this device's own key
 * as soon as the app opens, so a device that already holds the shop is connected too.
 * The code is kept only when the server could not be reached, so it can be retried.
 */
export async function enrollPendingInvite(): Promise<void> {
  const code = getPendingInvite();
  const url = getServerUrl();
  if (!code || !url || getDeviceKey()) return;
  try {
    const enrolled = await enroll(url, code, deviceLabel());
    setDeviceKey(enrolled.key);
    setDeviceRole(enrolled.role);
    setPendingInvite("");
  } catch (caught) {
    const offline = caught instanceof Error && caught.message.startsWith("Impossible de joindre");
    if (!offline) setPendingInvite("");
  }
}
