import { describe, expect, test } from "vitest";
import { convertQuantity, formatQty, fromBaseQuantity, roundQty, toBaseQuantity } from "./units";

describe("conversion d'unités", () => {
  test("2 paquets de 6 font 12 bouteilles", () => {
    expect(toBaseQuantity(2, 6)).toBe(12);
    expect(fromBaseQuantity(12, 6)).toBe(2);
  });

  test("un sac de 25 kg et le détail au kilo", () => {
    expect(toBaseQuantity(1, 25)).toBe(25);
    expect(toBaseQuantity(0.5, 1)).toBe(0.5);
    expect(convertQuantity(2, 25, 1)).toBe(50);
    expect(convertQuantity(50, 1, 25)).toBe(2);
  });

  test("un bidon de 5 L vaut 5 bouteilles d'un litre", () => {
    expect(convertQuantity(1, 5, 1)).toBe(5);
    expect(fromBaseQuantity(7, 5)).toBe(1.4);
  });

  test("les quantités sont arrondies au millième", () => {
    expect(roundQty(0.1 + 0.2)).toBe(0.3);
    expect(toBaseQuantity(1 / 3, 1)).toBe(0.333);
  });

  test("un facteur nul ou négatif est refusé", () => {
    expect(() => toBaseQuantity(1, 0)).toThrow(/Facteur/);
    expect(() => convertQuantity(1, -2, 1)).toThrow(/Facteur/);
    expect(() => toBaseQuantity(-1, 1)).toThrow(/Quantité/);
  });

  test("le format français des quantités", () => {
    expect(formatQty(1.5).replace(/\s/g, "")).toBe("1,5");
    expect(formatQty(12).replace(/\s/g, "")).toBe("12");
  });
});
