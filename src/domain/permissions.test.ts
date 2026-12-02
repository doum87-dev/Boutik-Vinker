import { describe, expect, test } from "vitest";
import { can, normalizePermissions } from "./permissions";

describe("droits du gérant", () => {
  test("tout est permis par défaut, et rien à un vendeur", () => {
    expect(can({ role: "owner" }, "discount")).toBe(true);
    expect(can({ role: "owner", permissions: {} }, "stock")).toBe(true);
    expect(can({ role: "seller" }, "discount")).toBe(false);
    expect(can(null, "stock")).toBe(false);
  });

  test("un droit retiré est refusé, les autres restent", () => {
    const owner = { role: "owner", permissions: { discount: false } as const };
    expect(can(owner, "discount")).toBe(false);
    expect(can(owner, "voidSale")).toBe(true);
  });

  test("seuls les droits connus et retirés sont gardés", () => {
    expect(normalizePermissions({ discount: false, stock: true, bidon: false })).toEqual({ discount: false });
    expect(normalizePermissions({ stock: true })).toBeUndefined();
    expect(normalizePermissions("x")).toBeUndefined();
    expect(normalizePermissions(null)).toBeUndefined();
  });
});
