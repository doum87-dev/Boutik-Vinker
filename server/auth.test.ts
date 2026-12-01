import { describe, expect, test } from "vitest";
import { canPush, FailureLimiter, hashSecret, newDeviceKey, newInviteCode, normalizeCode } from "./auth.ts";

describe("codes et clés", () => {
  test("un code d'invitation a 12 caractères lisibles", () => {
    const code = newInviteCode();
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(code).not.toMatch(/[01OI]/);
    expect(newInviteCode()).not.toBe(code);
  });

  test("la saisie du code tolère minuscules, espaces et tirets", () => {
    expect(normalizeCode("abcd efgh-jklm")).toBe("ABCDEFGHJKLM");
    expect(hashSecret(normalizeCode("abcd-efgh-jklm"))).toBe(hashSecret("ABCDEFGHJKLM"));
  });

  test("les clés d'appareil sont longues et uniques", () => {
    const key = newDeviceKey();
    expect(key.length).toBeGreaterThanOrEqual(40);
    expect(newDeviceKey()).not.toBe(key);
  });
});

describe("droits par type d'appareil", () => {
  test("un appareil gérant peut tout envoyer", () => {
    for (const type of ["sale.create", "product.upsert", "stock.entry", "seller.upsert", "settings.upsert"]) {
      expect(canPush("owner", type)).toBe(true);
    }
  });

  test("une caisse vend mais ne modifie pas la boutique", () => {
    for (const type of ["sale.create", "repayment.create", "customer.upsert"]) expect(canPush("till", type)).toBe(true);
    for (const type of ["product.upsert", "stock.entry", "seller.upsert", "settings.upsert"]) expect(canPush("till", type)).toBe(false);
  });

  test("annuler une vente est réservé à un appareil gérant", () => {
    expect(canPush("owner", "sale.void", { id: "v", saleId: "s" })).toBe(true);
    expect(canPush("till", "sale.void", { id: "v", saleId: "s" })).toBe(false);
  });

  test("dépenses, fonds et prêts sont réservés à un appareil gérant", () => {
    for (const type of ["ledger.create", "ledger.void"]) {
      expect(canPush("owner", type, { id: "x" })).toBe(true);
      expect(canPush("till", type, { id: "x" })).toBe(false);
    }
  });

  test("une remise sur ticket ne vient pas d'une caisse", () => {
    expect(canPush("till", "sale.create", { id: "s", lines: [] })).toBe(true);
    expect(canPush("till", "sale.create", { id: "s", lines: [], discount: 0 })).toBe(true);
    expect(canPush("till", "sale.create", { id: "s", lines: [], discount: 500 })).toBe(false);
    expect(canPush("owner", "sale.create", { id: "s", lines: [], discount: 500 })).toBe(true);
  });
});

describe("limite d'essais", () => {
  test("bloque après trop d'échecs puis relâche la fenêtre écoulée", () => {
    let now = 0;
    const limiter = new FailureLimiter(3, 1000, () => now);
    limiter.fail("ip");
    limiter.fail("ip");
    expect(limiter.blocked("ip")).toBe(false);
    limiter.fail("ip");
    expect(limiter.blocked("ip")).toBe(true);
    expect(limiter.blocked("autre")).toBe(false);
    now = 1500;
    expect(limiter.blocked("ip")).toBe(false);
  });
});
