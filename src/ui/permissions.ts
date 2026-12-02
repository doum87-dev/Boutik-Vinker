import { can, type PermissionId } from "../domain/permissions";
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

/** One of the owner's rights, which the administrator may have taken away. Always false for a seller. */
export function useCan(permission: PermissionId): boolean {
  const { seller } = useSession();
  return can(seller, permission);
}

/** Shown where a screen is closed to an owner whose right was taken away. */
export const FORBIDDEN_TEXT = "Cette fonction a été désactivée pour votre compte par l'administrateur.";
