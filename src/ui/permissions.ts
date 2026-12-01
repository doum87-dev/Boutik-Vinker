import { getDeviceRole } from "../sync/config";
import { useSession } from "./session";

/**
 * Cancelling a sale and granting a discount belong to the owner, on an owner device.
 * A till device is refused by the server for both, so the screens do not offer them there.
 */
export function useManagerRights(): boolean {
  const { seller } = useSession();
  return seller.role === "owner" && getDeviceRole() !== "till";
}
