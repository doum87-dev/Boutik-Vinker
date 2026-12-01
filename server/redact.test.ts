import { describe, expect, test } from "vitest";
import type { StoredOperation } from "./journal.ts";
import { redactAll, redactForTill } from "./redact.ts";

const op = (type: string, payload: unknown, seq = 1): StoredOperation => ({ id: `op${seq}`, seq, type, payload, createdAt: "2026-10-01T08:00:00.000Z", deviceId: "d" });
const HASH = "pbkdf2$310000$c2FsdA==$aGFzaA==";

describe("ce qu'une caisse a le droit de lire", () => {
  test("un prix d'achat saisi après coup (stock.cost) n'est jamais envoyé", () => {
    expect(redactForTill(op("stock.cost", { entryId: "e1", purchaseCost: 300 }))).toBeNull();
  });

  test("une entrée de stock part sans son prix d'achat, le reste est intact", () => {
    const entry = { id: "e1", productId: "p", quantity: 10, purchaseCost: 300, supplierName: "Marché" };
    const sent = redactForTill(op("stock.entry", entry));
    expect(sent?.payload).toEqual({ ...entry, purchaseCost: null });
    expect(JSON.stringify(sent)).not.toContain("300");
    expect(entry.purchaseCost).toBe(300); // l'original n'est pas modifié
  });

  test("une entrée sans prix reste telle quelle", () => {
    const entry = { id: "e1", productId: "p", quantity: 10, purchaseCost: null };
    expect(redactForTill(op("stock.entry", entry))?.payload).toEqual(entry);
  });

  test("le code d'un gérant n'est pas envoyé", () => {
    const sent = redactForTill(op("seller.upsert", { id: "o", name: "Awa", role: "owner", pin: HASH, active: true }));
    expect((sent?.payload as { pin: string }).pin).toBe("");
    expect((sent?.payload as { name: string }).name).toBe("Awa");
  });

  test("le code d'un vendeur part haché (nécessaire pour se connecter hors ligne)", () => {
    const seller = { id: "s", name: "Kouamé", role: "seller", pin: HASH, active: true };
    expect(redactForTill(op("seller.upsert", seller))?.payload).toEqual(seller);
  });

  test("un ancien code en clair n'est jamais envoyé : il livrerait le code lui-même", () => {
    const sent = redactForTill(op("seller.upsert", { id: "s", name: "Kouamé", role: "seller", pin: "5678", active: true }));
    expect(JSON.stringify(sent)).not.toContain("5678");
  });

  test("les dépenses, fonds et prêts ne sont jamais envoyés à une caisse", () => {
    expect(redactForTill(op("ledger.create", { id: "x", amount: 5000 }))).toBeNull();
    expect(redactForTill(op("ledger.void", { id: "v", entryId: "x" }))).toBeNull();
  });

  test("les autres opérations passent sans changement", () => {
    for (const type of ["sale.create", "product.upsert", "settings.upsert", "sale.void", "customer.upsert"]) {
      const original = op(type, { id: "x", total: 100 });
      expect(redactForTill(original)).toBe(original);
    }
  });

  test("une charge utile absente ou étrange ne fait pas planter", () => {
    expect(redactForTill(op("stock.entry", null))?.payload).toBeNull();
    expect(redactForTill(op("seller.upsert", "texte"))?.payload).toBe("texte");
  });

  test("redactAll retire les prix d'achat tardifs et garde l'ordre", () => {
    const kept = redactAll([op("sale.create", { id: "a" }, 1), op("stock.cost", { entryId: "e" }, 2), op("sale.create", { id: "b" }, 3)]);
    expect(kept.map((item) => item.seq)).toEqual([1, 3]);
  });
});
