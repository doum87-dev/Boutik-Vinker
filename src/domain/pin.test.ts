import { describe, expect, test } from "vitest";
import { hashPin, isHashedPin, isWeakPin, LEGACY_PIN_LENGTH, PIN_LENGTH, pinLengthOf, verifyPin } from "./pin";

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

describe("codes à 6 chiffres", () => {
  test("les nouveaux codes ont 6 chiffres, les anciens restent à 4", () => {
    expect(PIN_LENGTH).toBe(6);
    expect(pinLengthOf({})).toBe(LEGACY_PIN_LENGTH);
    expect(pinLengthOf({ pinLength: 6 })).toBe(6);
    expect(pinLengthOf({ pinLength: 4 })).toBe(4);
  });

  test("le hachage est lent et un code à 6 chiffres se vérifie", async () => {
    const stored = await hashPin("482915");
    expect(stored.split("$")[1]).toBe("310000");
    expect(await verifyPin("482915", stored)).toBe(true);
    expect(await verifyPin("482916", stored)).toBe(false);
  });

  test("les codes évidents sont refusés", () => {
    for (const weak of ["000000", "111111", "123456", "654321", "121212", "123123", "135791", "246802", "112233", "159753", "890123"]) {
      expect(isWeakPin(weak), weak).toBe(true);
    }
    for (const fine of ["482915", "736204", "190384", "502817", "914302"]) expect(isWeakPin(fine), fine).toBe(false);
  });
});
