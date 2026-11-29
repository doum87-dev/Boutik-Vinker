import { getPendingInvite, getSellerHint, getServerUrl } from "./config";

const SKIP_KEY = "boutik-vinker-install-skipped";

export function isIosBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const ipad = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || ipad;
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function skipped(): boolean {
  try {
    return sessionStorage.getItem(SKIP_KEY) === "1";
  } catch {
    return false;
  }
}

export function skipInstallFirst(): void {
  try {
    sessionStorage.setItem(SKIP_KEY, "1");
  } catch {
    // ignore
  }
}

/**
 * On iPhone, the app added to the home screen does not share Safari's storage. An invitation
 * spent in Safari would not connect the installed app, so the installation comes first.
 */
export function needsInstallFirst(): boolean {
  return isIosBrowser() && !isStandalone() && Boolean(getPendingInvite()) && !skipped();
}

/** The invitation as a link, rebuilt from what the opened link left in storage. */
export function pendingInviteLink(): string {
  const hint = getSellerHint();
  return `${window.location.origin}${window.location.pathname}?serveur=${encodeURIComponent(getServerUrl())}&invite=${getPendingInvite()}${hint ? `&vendeur=${hint}` : ""}`;
}
