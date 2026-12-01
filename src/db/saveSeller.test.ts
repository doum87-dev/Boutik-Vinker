import { beforeEach, describe, expect, test } from "vitest";
import { isHashedPin, verifyPin } from "../domain/pin";
import type { Seller } from "../domain/types";
import { db } from "./db";
import { clearAll } from "./projectionKit";
import { saveSeller } from "./repository";

const seller = (extra: Partial<Seller> = {}): Seller => ({ id: "s1", name: "Kouamé", pin: "482915", role: "seller", active: true, updatedAt: "2026-10-01T08:00:00.000Z", ...extra });

beforeEach(clearAll);

describe("codes des vendeurs", () => {
  test("un nouveau code à 6 chiffres est enregistré haché, avec sa longueur", async () => {
    await saveSeller(seller());
    const saved = await db.sellers.get("s1");
    expect(isHashedPin(saved!.pin)).toBe(true);
    expect(saved?.pinLength).toBe(6);
    expect(await verifyPin("482915", saved!.pin)).toBe(true);
  });

  test("un nouveau code à 4 chiffres est refusé", async () => {
    await expect(saveSeller(seller({ pin: "4829" }))).rejects.toThrow(/6 chiffres/);
    expect(await db.sellers.count()).toBe(0);
  });

  test("un code évident est refusé", async () => {
    for (const pin of ["123456", "000000", "121212", "654321"]) await expect(saveSeller(seller({ pin }))).rejects.toThrow(/trop simple/);
  });

  test("un ancien code à 4 chiffres est mis à niveau en restant à 4 chiffres (connexion)", async () => {
    await saveSeller(seller({ pin: "5678", pinLength: 4 }));
    const saved = await db.sellers.get("s1");
    expect(isHashedPin(saved!.pin)).toBe(true);
    expect(saved?.pinLength).toBe(4);
    expect(await verifyPin("5678", saved!.pin)).toBe(true);
  });

  test("changer un ancien code en code à 6 chiffres passe à 6", async () => {
    await saveSeller(seller({ pin: "5678", pinLength: 4 }));
    const old = (await db.sellers.get("s1"))!;
    await saveSeller({ ...old, pin: "736204", updatedAt: "2026-10-02T08:00:00.000Z" });
    expect((await db.sellers.get("s1"))?.pinLength).toBe(6);
  });

  test("renommer un vendeur ne touche pas à son code haché ni à sa longueur", async () => {
    await saveSeller(seller());
    const saved = (await db.sellers.get("s1"))!;
    await saveSeller({ ...saved, name: "Kouamé Yao", updatedAt: "2026-10-02T08:00:00.000Z" });
    const renamed = (await db.sellers.get("s1"))!;
    expect(renamed.pin).toBe(saved.pin);
    expect(renamed.pinLength).toBe(6);
  });

  test("un ancien code sans longueur reste à 4 quand on le renomme", async () => {
    const stored = { ...seller({ pin: "pbkdf2$1$c2FsdA==$aGFzaA==" }) };
    await saveSeller(stored);
    expect((await db.sellers.get("s1"))?.pinLength).toBe(4);
  });
});
