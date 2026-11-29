import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import pg from "pg";
import { ensureSchema, pullOperations, pushOperations, type IncomingOperation } from "./journal.ts";

// Needs a disposable database: TEST_DATABASE_URL=postgresql://… npm test
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("journal Postgres", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url, max: 10 });
    await ensureSchema(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE operations");
  });

  test("un identifiant déjà reçu n'est pas dupliqué", async () => {
    const first = await pushOperations(pool, [op("a", "2026-10-25T08:00:00Z"), op("b", "2026-10-25T08:01:00Z")]);
    const retry = await pushOperations(pool, [op("b", "2026-10-25T08:01:00Z"), op("c", "2026-10-25T08:02:00Z")]);
    expect(first).toEqual([
      { id: "a", status: "applied", seq: 1 },
      { id: "b", status: "applied", seq: 2 },
    ]);
    expect(retry).toEqual([
      { id: "b", status: "duplicate", seq: 2 },
      { id: "c", status: "applied", seq: 3 },
    ]);
    const pulled = await pullOperations(pool, 1);
    expect(pulled.lastSeq).toBe(3);
    expect(pulled.operations.map((item) => item.id)).toEqual(["b", "c"]);
    expect(pulled.operations[0].payload).toEqual({ id: "b", note: "Attiéké é" });
  });

  test("des caisses simultanées reçoivent des seq uniques et sans trou", async () => {
    const batches = Array.from({ length: 8 }, (_, caisse) =>
      Array.from({ length: 5 }, (_, index) => op(`c${caisse}-${index}`, `2026-10-25T09:0${index}:00Z`)),
    );
    // The same batch twice in parallel must still store each operation once.
    await Promise.all([...batches, batches[0]].map((batch) => pushOperations(pool, batch)));
    const pulled = await pullOperations(pool, 0);
    expect(pulled.operations.map((item) => item.seq)).toEqual(Array.from({ length: 40 }, (_, index) => index + 1));
    expect(new Set(pulled.operations.map((item) => item.id)).size).toBe(40);
  });

  test("l'import garde les seq de Google Sheets", async () => {
    const fromSheets = [op("x", "2026-10-01T08:00:00Z"), op("y", "2026-10-02T08:00:00Z")];
    await pushOperations(pool, fromSheets, new Map([["x", 7], ["y", 12]]));
    const next = await pushOperations(pool, [op("z", "2026-10-25T08:00:00Z")]);
    expect(next[0].seq).toBe(13);
    expect((await pullOperations(pool, 7)).operations.map((item) => item.id)).toEqual(["y", "z"]);
  });

  test("une boutique ne voit que ses propres opérations", async () => {
    await pushOperations(pool, [op("a1", "2026-10-25T08:00:00Z")], undefined, undefined, "boutique-a");
    await pushOperations(pool, [op("b1", "2026-10-25T08:01:00Z")], undefined, undefined, "boutique-b");
    const seenByA = await pullOperations(pool, 0, "boutique-a");
    const seenByB = await pullOperations(pool, 0, "boutique-b");
    expect(seenByA.operations.map((item) => item.id)).toEqual(["a1"]);
    expect(seenByB.operations.map((item) => item.id)).toEqual(["b1"]);
    expect((await pullOperations(pool, 0, "boutique-c")).operations).toEqual([]);
  });

  test("les gérants sont comptés boutique par boutique", async () => {
    const owner = (id: string, shop: string) =>
      pushOperations(pool, [{ id: `o-${id}-${shop}`, type: "seller.upsert", payload: { id, role: "owner" }, createdAt: "2026-10-25T08:00:00Z" }], undefined, undefined, shop);
    expect((await owner("g1", "boutique-a"))[0].status).toBe("applied");
    expect((await owner("g2", "boutique-a"))[0].status).toBe("applied");
    expect((await owner("g3", "boutique-b"))[0].status).toBe("applied");
  });

  test("une opération incomplète est refusée", async () => {
    await expect(pushOperations(pool, [{ id: "", type: "sale.create", payload: null, createdAt: "x" }])).rejects.toThrow("Opération incomplète.");
  });
});

function op(id: string, createdAt: string): IncomingOperation {
  return { id, type: "sale.create", payload: { id, note: "Attiéké é" }, createdAt, deviceId: "caisse" };
}
