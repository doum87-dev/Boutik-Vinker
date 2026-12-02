import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import pg from "pg";
import { ensureSchema, pullOperations, pushOperations, type IncomingOperation } from "./journal.ts";
import { redactAll } from "./redact.ts";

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

  test("un appareil ne peut pas se redonner un droit retiré par l'administrateur", async () => {
    const base = { id: "g1", name: "Awa", role: "owner", active: true, pin: "x" };
    // L'administrateur retire « remises » (ce qu'il écrit n'est pas filtré).
    await pushOperations(pool, [{ id: "s1", type: "seller.upsert", payload: { ...base, permissions: { discount: false } }, createdAt: "2026-10-25T08:00:00Z", deviceId: "admin" }]);
    // Le gérant réécrit sa fiche depuis son appareil, en effaçant la restriction et en tentant d'en ajouter une inconnue.
    await pushOperations(pool, [{ id: "s2", type: "seller.upsert", payload: { ...base, name: "Awa K.", permissions: { voidSale: false, bidon: false } }, createdAt: "2026-10-25T09:00:00Z", deviceId: "dev" }], undefined, undefined, undefined, true);
    const stored = (await pullOperations(pool, 0)).operations.find((item) => item.id === "s2");
    expect((stored?.payload as { permissions?: unknown }).permissions).toEqual({ discount: false });
    expect((stored?.payload as { name: string }).name).toBe("Awa K.");
    // Sans restriction en base, rien n'est inventé par l'appareil.
    await pushOperations(pool, [{ id: "s3", type: "seller.upsert", payload: { id: "g2", name: "Moi", role: "owner", active: true, pin: "x", permissions: { stock: false } }, createdAt: "2026-10-25T10:00:00Z", deviceId: "dev" }], undefined, undefined, undefined, true);
    const free = (await pullOperations(pool, 0)).operations.find((item) => item.id === "s3");
    expect((free?.payload as { permissions?: unknown }).permissions).toBeUndefined();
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

  test("une caisse ne reçoit ni prix d'achat ni code de gérant, et son curseur avance quand même", async () => {
    const entry = { id: "e1", productId: "p", quantity: 10, purchaseCost: 300 };
    await pushOperations(pool, [
      { id: "ent", type: "stock.entry", payload: entry, createdAt: "2026-10-25T08:00:00Z" },
      { id: "cost", type: "stock.cost", payload: { entryId: "e1", purchaseCost: 300 }, createdAt: "2026-10-25T08:01:00Z" },
      { id: "own", type: "seller.upsert", payload: { id: "g", name: "Awa", role: "owner", pin: "pbkdf2$1$a$b" }, createdAt: "2026-10-25T08:02:00Z" },
      { id: "sel", type: "seller.upsert", payload: { id: "v", name: "Kouamé", role: "seller", pin: "pbkdf2$1$a$b" }, createdAt: "2026-10-25T08:03:00Z" },
    ]);
    const forTill = await pullOperations(pool, 0, undefined, redactAll);
    expect(forTill.operations.map((item) => item.id)).toEqual(["ent", "own", "sel"]);
    expect(forTill.lastSeq).toBe(4);
    expect(JSON.stringify(forTill.operations)).not.toContain("300");
    const owner = forTill.operations.find((item) => item.id === "own");
    expect((owner?.payload as { pin: string }).pin).toBe("");
    expect(((forTill.operations.find((item) => item.id === "sel")?.payload) as { pin: string }).pin).toMatch(/^pbkdf2/);
    // Un appareil gérant, lui, reçoit tout.
    const forOwner = await pullOperations(pool, 0);
    expect(forOwner.operations).toHaveLength(4);
    expect(JSON.stringify(forOwner.operations)).toContain("300");
  });

  test("un long journal est rendu par lots : le curseur suit les lignes lues, même si le filtre les retient toutes", async () => {
    const ops = Array.from({ length: 7 }, (_, index) => op(`n${index + 1}`, `2026-10-25T08:0${index}:00Z`));
    await pushOperations(pool, ops);
    const first = await pullOperations(pool, 0, undefined, undefined, 3);
    expect(first.operations.map((item) => item.seq)).toEqual([1, 2, 3]);
    expect(first).toMatchObject({ lastSeq: 3, hasMore: true });
    const second = await pullOperations(pool, first.lastSeq, undefined, undefined, 3);
    expect(second.operations.map((item) => item.seq)).toEqual([4, 5, 6]);
    expect(second).toMatchObject({ lastSeq: 6, hasMore: true });
    const last = await pullOperations(pool, second.lastSeq, undefined, undefined, 3);
    expect(last.operations.map((item) => item.seq)).toEqual([7]);
    expect(last).toMatchObject({ lastSeq: 7, hasMore: false });
    // Un lot exactement plein à la toute fin ne promet pas une suite qui n'existe pas.
    const exact = await pullOperations(pool, 4, undefined, undefined, 3);
    expect(exact).toMatchObject({ lastSeq: 7, hasMore: false });
    // La limite par défaut est de 500, et un appareil ne peut pas en demander une démesurée.
    expect((await pullOperations(pool, 0)).hasMore).toBe(false);
  });

  test("une page entière d'opérations retenues pour une caisse avance quand même le curseur", async () => {
    await pushOperations(pool, [
      { id: "k1", type: "sale.create", payload: { id: "a" }, createdAt: "2026-10-25T08:00:00Z" },
      { id: "c1", type: "stock.cost", payload: { entryId: "e" }, createdAt: "2026-10-25T08:01:00Z" },
      { id: "c2", type: "stock.cost", payload: { entryId: "e" }, createdAt: "2026-10-25T08:02:00Z" },
      { id: "c3", type: "stock.cost", payload: { entryId: "e" }, createdAt: "2026-10-25T08:03:00Z" },
      { id: "k2", type: "sale.create", payload: { id: "b" }, createdAt: "2026-10-25T08:04:00Z" },
    ]);
    const page = await pullOperations(pool, 1, undefined, redactAll, 3); // lit c1, c2, c3 : tout est retenu
    expect(page.operations).toEqual([]);
    expect(page).toMatchObject({ lastSeq: 4, hasMore: true });
    const next = await pullOperations(pool, page.lastSeq, undefined, redactAll, 3);
    expect(next.operations.map((item) => item.id)).toEqual(["k2"]);
    expect(next.hasMore).toBe(false);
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
