import { describe, expect, test } from "vitest";
import { buildInviteLink } from "./inviteLink";

describe("lien d'invitation", () => {
  test("utilise les adresses publiques données par le serveur", () => {
    const { link, local } = buildInviteLink(
      { code: "ABCD-EFGH-JKLM", appUrl: "https://app.exemple.com", serverUrl: "https://sync.exemple.com" },
      "vendeur-1",
    );
    expect(link).toBe("https://app.exemple.com/?serveur=https%3A%2F%2Fsync.exemple.com&invite=ABCD-EFGH-JKLM&vendeur=vendeur-1");
    expect(local).toBe(false);
  });

  test("sans vendeur, pas de paramètre vendeur", () => {
    const { link } = buildInviteLink({ code: "ABCD-EFGH-JKLM", appUrl: "https://app.exemple.com", serverUrl: "https://sync.exemple.com" });
    expect(link).not.toContain("vendeur=");
  });

  test("signale un lien qui pointe vers cet ordinateur", () => {
    expect(buildInviteLink({ code: "X", appUrl: "http://localhost:5173", serverUrl: "https://sync.exemple.com" }).local).toBe(true);
    expect(buildInviteLink({ code: "X", appUrl: "https://app.exemple.com", serverUrl: "http://127.0.0.1:8787" }).local).toBe(true);
  });
});
