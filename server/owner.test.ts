import { describe, expect, test } from "vitest";
import { acceptsOperation, type IncomingOperation } from "./journal.ts";

function seller(id: string, role: string): IncomingOperation {
  return { id: `op-${id}-${role}`, type: "seller.upsert", payload: { id, role }, createdAt: "2026-10-25T08:00:00Z" };
}

describe("un seul gérant", () => {
  test("le premier gérant est accepté", () => {
    expect(acceptsOperation(new Map(), seller("a", "owner"))).toBe(true);
  });

  test("un second gérant est refusé", () => {
    expect(acceptsOperation(new Map([["a", "owner"]]), seller("intrus", "owner"))).toBe(false);
  });

  test("le gérant peut modifier son propre profil", () => {
    expect(acceptsOperation(new Map([["a", "owner"]]), seller("a", "owner"))).toBe(true);
  });

  test("un vendeur ne devient pas gérant", () => {
    expect(acceptsOperation(new Map([["a", "owner"], ["v", "seller"]]), seller("v", "owner"))).toBe(false);
  });

  test("le gérant ne peut pas être rétrogradé", () => {
    expect(acceptsOperation(new Map([["a", "owner"]]), seller("a", "seller"))).toBe(false);
  });

  test("les vendeurs et les autres opérations passent", () => {
    expect(acceptsOperation(new Map([["a", "owner"]]), seller("v", "seller"))).toBe(true);
    expect(acceptsOperation(new Map(), { id: "x", type: "sale.create", payload: {}, createdAt: "2026-10-25T08:00:00Z" })).toBe(true);
  });
});
