import { describe, expect, test } from "vitest";
import { hashPin, isHashedPin, verifyPin } from "./pin";

describe("code PIN", () => {
  test("un code haché ne contient pas le code et se vérifie", async () => {
    const stored = await hashPin("0706");
    expect(isHashedPin(stored)).toBe(true);
    expect(stored).not.toContain("0706");
    expect(await verifyPin("0706", stored)).toBe(true);
    expect(await verifyPin("0707", stored)).toBe(false);
  });

  test("deux hachages du même code diffèrent (sel)", async () => {
    expect(await hashPin("1234")).not.toBe(await hashPin("1234"));
  });

  test("un ancien code en clair reste accepté", async () => {
    expect(await verifyPin("1234", "1234")).toBe(true);
    expect(await verifyPin("4321", "1234")).toBe(false);
  });

  test("un enregistrement abîmé est refusé", async () => {
    expect(await verifyPin("1234", "pbkdf2$abc$x$y")).toBe(false);
  });
});
