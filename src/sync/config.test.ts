import { describe, expect, test } from "vitest";
import { normalizeServerUrl } from "./config";

describe("adresse du serveur", () => {
  test("garde l'adresse de base", () => {
    expect(normalizeServerUrl(" https://exemple.ms/ ")).toBe("https://exemple.ms");
  });

  test("un ancien lien avec jeton est ramené à l'adresse de base", () => {
    expect(normalizeServerUrl("https://exemple.ms/sync/SECRET")).toBe("https://exemple.ms");
  });

  test("refuse ce qui n'est pas une adresse web", () => {
    expect(normalizeServerUrl("javascript:alert(1)")).toBe("");
    expect(normalizeServerUrl("")).toBe("");
  });
});
