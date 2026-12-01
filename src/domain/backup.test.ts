import { describe, expect, test } from "vitest";
import { backupAgeLabel, backupDue, backupFileName, BACKUP_EVERY_DAYS, buildBackup, describeBackup, parseBackup } from "./backup";
import type { SyncOperation } from "./types";

const op = (id: string, type: SyncOperation["type"], payload: unknown, createdAt = "2026-10-01T08:00:00.000Z"): SyncOperation => ({ id, type, payload, createdAt, deviceId: "d1" });
const sample = () => [op("a", "product.upsert", { id: "p1", name: "Eau" }), op("b", "sale.create", { id: "s1" }, "2026-10-03T09:00:00.000Z"), op("c", "sale.create", { id: "s2" }, "2026-10-02T09:00:00.000Z")];
const DAY = 86_400_000;

describe("sauvegarde : fichier", () => {
  test("ce qu'on écrit se relit à l'identique, sans les champs propres à l'appareil", () => {
    const stored = sample().map((item, index) => ({ ...item, synced: index === 0, seq: index }));
    const backup = buildBackup(stored, "Supérette Akwaba", new Date("2026-11-01T10:00:00Z"));
    expect(backup.operations[0]).toEqual({ id: "a", type: "product.upsert", payload: { id: "p1", name: "Eau" }, createdAt: "2026-10-01T08:00:00.000Z", deviceId: "d1" });
    expect(JSON.stringify(backup)).not.toContain("seq");
    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.ok && parsed.backup).toEqual(backup);
  });

  test("un fichier qui n'est pas une sauvegarde est refusé, avec une phrase claire", () => {
    for (const text of ["", "pas du json", "[]", "null", JSON.stringify({ hello: 1 }), JSON.stringify({ format: "autre" })]) {
      const parsed = parseBackup(text);
      expect(parsed.ok).toBe(false);
      expect(!parsed.ok && parsed.error).toMatch(/sauvegarde/);
    }
  });

  test("une version plus récente que l'application est refusée", () => {
    const parsed = parseBackup(JSON.stringify({ ...buildBackup(sample(), "x"), version: 99 }));
    expect(!parsed.ok && parsed.error).toMatch(/plus récente/);
  });

  test("une opération abîmée fait refuser tout le fichier : on n'en restaure pas la moitié", () => {
    const base = buildBackup(sample(), "x");
    const broken: Array<[string, unknown]> = [
      ["sans identifiant", { ...base.operations[0], id: "" }],
      ["type inconnu", { ...base.operations[0], type: "stock.explode" }],
      ["date illisible", { ...base.operations[0], createdAt: "hier" }],
      ["sans contenu", { ...base.operations[0], payload: null }],
      ["pas un objet", 42],
    ];
    for (const [label, item] of broken) {
      const parsed = parseBackup(JSON.stringify({ ...base, operations: [item, ...base.operations.slice(1)] }));
      expect(parsed.ok, label).toBe(false);
      expect(!parsed.ok && parsed.error, label).toMatch(/opération|abîmée|inconnu/);
    }
  });

  test("les doublons sont retirés et les champs en trop ignorés", () => {
    const base = buildBackup(sample(), "x");
    const parsed = parseBackup(JSON.stringify({ ...base, operations: [...base.operations, { ...base.operations[0], extra: "x" }] }));
    expect(parsed.ok && parsed.backup.operations).toHaveLength(3);
    expect(parsed.ok && JSON.stringify(parsed.backup)).not.toContain("extra");
  });

  test("un type connu de l'application est toujours accepté (sale.void, stock.cost…)", () => {
    const types = ["settings.upsert", "seller.upsert", "product.upsert", "customer.upsert", "stock.entry", "stock.cost", "stock.adjustment", "day.close", "supplier.upsert", "sale.create", "sale.void", "repayment.create"] as const;
    const ops = types.map((type, index) => op(`o${index}`, type, { id: `x${index}` }));
    const parsed = parseBackup(JSON.stringify(buildBackup(ops, "x")));
    expect(parsed.ok && parsed.backup.operations).toHaveLength(types.length);
  });

  test("nom de fichier sans accents ni caractères gênants", () => {
    expect(backupFileName("Supérette d'Akwaba (Cocody) !", new Date("2026-11-03T10:00:00Z"))).toBe("boutik-sauvegarde-superette-d-akwaba-cocody-2026-11-03.json");
    expect(backupFileName("", new Date("2026-11-03T10:00:00Z"))).toBe("boutik-sauvegarde-boutique-2026-11-03.json");
  });
});

describe("sauvegarde : résumé avant de restaurer", () => {
  test("compte ce qui est nouveau pour cet appareil, les ventes, les produits et la période", () => {
    const backup = buildBackup(sample(), "x");
    const summary = describeBackup(backup, new Set(["a"]));
    expect(summary).toEqual({ total: 3, fresh: 2, sales: 2, products: 1, from: "2026-10-01T08:00:00.000Z", to: "2026-10-03T09:00:00.000Z" });
    expect(describeBackup(backup, new Set(["a", "b", "c"])).fresh).toBe(0);
    expect(describeBackup(buildBackup([], "x"), new Set())).toMatchObject({ total: 0, from: null, to: null });
  });
});

describe("sauvegarde : rappel hebdomadaire", () => {
  const T = Date.UTC(2026, 10, 10, 12, 0, 0);
  test("jamais sauvegardé : le rappel part 7 jours après la première ouverture, pas avant", () => {
    expect(BACKUP_EVERY_DAYS).toBe(7);
    expect(backupDue(T, null, T - 3 * DAY, 0)).toBe(false);
    expect(backupDue(T, null, T - 7 * DAY, 0)).toBe(true);
    expect(backupDue(T, null, T - 30 * DAY, 0)).toBe(true);
  });

  test("déjà sauvegardé : 7 jours après la dernière sauvegarde", () => {
    const last = (days: number) => new Date(T - days * DAY).toISOString();
    expect(backupDue(T, last(2), T - 90 * DAY, 0)).toBe(false);
    expect(backupDue(T, last(6.9), T - 90 * DAY, 0)).toBe(false);
    expect(backupDue(T, last(7), T - 90 * DAY, 0)).toBe(true);
  });

  test("« plus tard » repousse le rappel", () => {
    expect(backupDue(T, null, T - 30 * DAY, T + DAY)).toBe(false);
    expect(backupDue(T, null, T - 30 * DAY, T - 1)).toBe(true);
  });

  test("une date illisible compte comme jamais", () => {
    expect(backupDue(T, "n'importe quoi", T - 10 * DAY, 0)).toBe(true);
    expect(backupAgeLabel(T, "n'importe quoi")).toBe("jamais");
  });

  test("ancienneté lisible", () => {
    const at = (days: number) => new Date(T - days * DAY).toISOString();
    expect([null, at(0), at(1), at(9)].map((value) => backupAgeLabel(T, value))).toEqual(["jamais", "aujourd'hui", "hier", "il y a 9 jours"]);
  });
});
