import { describe, expect, test } from "vitest";
import { fillDays, metricsSnapshot, recordError, recordRequest } from "./metrics.ts";

describe("activité par jour", () => {
  test("complète les jours sans activité et garde l'ordre", () => {
    const days = fillDays([{ day: "2026-11-28", sales: 3, ops: 9 }], "2026-11-29", 3);
    expect(days).toEqual([
      { day: "2026-11-27", sales: 0, ops: 0 },
      { day: "2026-11-28", sales: 3, ops: 9 },
      { day: "2026-11-29", sales: 0, ops: 0 },
    ]);
  });

  test("traverse un changement de mois", () => {
    expect(fillDays([], "2026-12-01", 3).map((row) => row.day)).toEqual(["2026-11-29", "2026-11-30", "2026-12-01"]);
  });
});

describe("compteurs du serveur", () => {
  test("compte les requêtes par adresse et par type de réponse", () => {
    const before = metricsSnapshot();
    recordRequest("/sync", 200);
    recordRequest("/sync", 401);
    recordRequest("/nimporte-quoi", 404);
    recordRequest("/sync", 429);
    recordRequest("/admin", 500);
    const after = metricsSnapshot();
    expect((after.requests["/sync"] ?? 0) - (before.requests["/sync"] ?? 0)).toBe(3);
    expect((after.requests.autre ?? 0) - (before.requests.autre ?? 0)).toBe(1);
    expect(after.classes.ok - before.classes.ok).toBe(1);
    expect(after.classes.client - before.classes.client).toBe(3);
    expect(after.classes.server - before.classes.server).toBe(1);
    expect(after.throttled - before.throttled).toBe(1);
  });

  test("garde les 20 dernières erreurs, la plus récente d'abord", () => {
    for (let index = 0; index < 25; index++) recordError("/sync", `erreur ${index}`);
    const { errors } = metricsSnapshot();
    expect(errors).toHaveLength(20);
    expect(errors[0].message).toBe("erreur 24");
  });
});
