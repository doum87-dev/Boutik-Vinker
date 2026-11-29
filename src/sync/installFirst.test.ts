import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { setPendingInvite, setSellerHint, setServerUrl } from "./config";
import { needsInstallFirst, pendingInviteLink, skipInstallFirst } from "./installFirst";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36";

function device(userAgent: string, standalone = false) {
  vi.stubGlobal("navigator", { userAgent, platform: "iPhone", maxTouchPoints: 5, standalone });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: standalone }), location: { origin: "https://app.exemple.com", pathname: "/" } });
}

describe("installation avant d'entrer (iPhone)", () => {
  beforeEach(() => {
    setServerUrl("https://sync.exemple.com");
    setPendingInvite("ABCD-EFGH-JKLM");
    setSellerHint("vendeur-1");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setPendingInvite("");
    setSellerHint("");
    setServerUrl("");
  });

  test("sur iPhone dans Safari, l'installation passe d'abord", () => {
    device(IPHONE);
    expect(needsInstallFirst()).toBe(true);
  });

  test("dans l'application installée ou sur Android, on entre directement", () => {
    device(IPHONE, true);
    expect(needsInstallFirst()).toBe(false);
    device(ANDROID);
    expect(needsInstallFirst()).toBe(false);
  });

  test("sans invitation en attente, rien à faire", () => {
    device(IPHONE);
    setPendingInvite("");
    expect(needsInstallFirst()).toBe(false);
  });

  test("on peut continuer sans installer", () => {
    device(IPHONE);
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    skipInstallFirst();
    expect(needsInstallFirst()).toBe(false);
  });

  test("le lien à copier reprend le serveur, le code et le vendeur", () => {
    device(IPHONE);
    expect(pendingInviteLink()).toBe("https://app.exemple.com/?serveur=https%3A%2F%2Fsync.exemple.com&invite=ABCD-EFGH-JKLM&vendeur=vendeur-1");
  });
});
