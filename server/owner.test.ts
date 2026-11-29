import { describe, expect, test } from "vitest";
import { acceptsOperation, type IncomingOperation } from "./journal.ts";

function seller(id: string, role: string): IncomingOperation {
  return { id: `op-${id}-${role}`, type: "seller.upsert", payload: { id, role }, createdAt: "2026-10-25T08:00:00Z" };
}

describe("plusieurs gérants", () => {
  test("le premier gérant est accepté", () => {
    expect(acceptsOperation(new Map(), seller("a", "owner"))).toBe(true);
  });

  test("un second gérant est accepté", () => {
    expect(acceptsOperation(new Map([["a", "owner"]]), seller("b", "owner"))).toBe(true);
  });

  test("un vendeur peut devenir gérant", () => {
    expect(acceptsOperation(new Map([["a", "owner"], ["v", "seller"]]), seller("v", "owner"))).toBe(true);
  });

  test("le dernier gérant ne peut pas être rétrogradé", () => {
    expect(acceptsOperation(new Map([["a", "owner"]]), seller("a", "seller"))).toBe(false);
  });

  test("un gérant peut être rétrogradé s'il en reste un autre", () => {
    expect(acceptsOperation(new Map([["a", "owner"], ["b", "owner"]]), seller("a", "seller"))).toBe(true);
  });

  test("les vendeurs et les autres opérations passent", () => {
    expect(acceptsOperation(new Map([["a", "owner"]]), seller("v", "seller"))).toBe(true);
    expect(acceptsOperation(new Map(), { id: "x", type: "sale.create", payload: {}, createdAt: "2026-10-25T08:00:00Z" })).toBe(true);
  });
});
