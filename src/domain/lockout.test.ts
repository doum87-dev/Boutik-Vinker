import { describe, expect, test } from "vitest";
import { afterFailure, FORGET_AFTER_MS, isLocked, LOCK_KEY, NO_LOCK, readLock, remainingSeconds, waitLabel, waitSeconds, writeLock } from "./lockout";

function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key), map };
}

describe("blocage progressif du code", () => {
  test("rien pour les deux premières erreurs, puis une attente qui grandit jusqu'à une heure", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 20].map(waitSeconds)).toEqual([0, 0, 5, 15, 30, 60, 300, 900, 3600, 3600]);
  });

  test("les erreurs s'accumulent et verrouillent l'écran", () => {
    let state = NO_LOCK;
    const t0 = 1_000_000;
    state = afterFailure(state, t0);
    state = afterFailure(state, t0 + 1_000);
    expect(isLocked(state, t0 + 1_000)).toBe(false);
    state = afterFailure(state, t0 + 2_000);
    expect(state.fails).toBe(3);
    expect(isLocked(state, t0 + 2_000)).toBe(true);
    expect(remainingSeconds(state, t0 + 2_000)).toBe(5);
    expect(isLocked(state, t0 + 7_100)).toBe(false);
    state = afterFailure(state, t0 + 8_000);
    expect(remainingSeconds(state, t0 + 8_000)).toBe(15);
  });

  test("après une journée sans erreur, le compte repart de zéro", () => {
    const old = afterFailure(afterFailure(afterFailure(NO_LOCK, 0), 1), 2);
    expect(old.fails).toBe(3);
    const later = afterFailure(old, 2 + FORGET_AFTER_MS + 1);
    expect(later.fails).toBe(1);
    expect(isLocked(later, 2 + FORGET_AFTER_MS + 1)).toBe(false);
  });

  test("le blocage survit à un rechargement de la page (stockage)", () => {
    const storage = memoryStorage();
    const state = afterFailure(afterFailure(afterFailure(NO_LOCK, 100), 200), 300);
    writeLock(state, storage);
    expect(readLock(storage)).toEqual(state); // « rechargement » : on relit
    writeLock(NO_LOCK, storage);
    expect(storage.map.has(LOCK_KEY)).toBe(false);
    expect(readLock(storage)).toEqual(NO_LOCK);
  });

  test("un stockage illisible ou absent ne bloque personne et ne plante pas", () => {
    const broken = { getItem: () => "{pas du json", setItem: () => { throw new Error("plein"); }, removeItem: () => undefined };
    expect(readLock(broken)).toEqual(NO_LOCK);
    expect(() => writeLock(afterFailure(NO_LOCK, 1), broken)).not.toThrow();
    expect(readLock({ getItem: () => JSON.stringify({ fails: "x" }) })).toEqual(NO_LOCK);
  });

  test("durées lisibles", () => {
    expect([1, 5, 60, 61, 900, 3600].map(waitLabel)).toEqual(["1 seconde", "5 secondes", "1 minute", "2 minutes", "15 minutes", "1 heure"]);
  });
});
