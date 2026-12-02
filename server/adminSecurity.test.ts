import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import pg from "pg";
import { verifyPin, isWeakPin } from "../src/domain/pin.ts";
import { adminAction, generateResetPin, recentAdminFailures, recordAdminLogin } from "./admin.ts";
import { ensureAuthSchema } from "./auth.ts";
import { ensureSchema, pushOperations } from "./journal.ts";
import { describeEvent, saleTotal, type SensitiveRow } from "./sensitive.ts";

const row = (type: string, payload: unknown, extra: Partial<SensitiveRow> = {}): SensitiveRow => ({ id: "x", type, payload, created_at: "2026-11-30T10:00:00Z", shop_id: "default", ...extra });

describe("événements sensibles (lecture)", () => {
  test("une annulation reprend le montant de la vente annulée", () => {
    const sale = { id: "s1", lines: [{ quantity: 2, unitPrice: 500 }, { quantity: 1, unitPrice: 300 }], discount: 100 };
    expect(saleTotal(sale)).toBe(1200);
    const event = describeEvent(row("sale.void", { saleId: "s1", reason: "Erreur", restock: true, sellerName: "Awa" }), "Chez Awa", new Map([["s1", 1200]]));
    expect(event).toMatchObject({ kind: "void", who: "Awa", amount: 1200, shopName: "Chez Awa" });
    expect(event?.summary).toContain("Erreur");
  });

  test("une vente sans remise n'est pas un événement, une remise l'est", () => {
    expect(describeEvent(row("sale.create", { lines: [], discount: 0 }), "", new Map())).toBeNull();
    const event = describeEvent(row("sale.create", { discount: 200, grossTotal: 2000, discountReason: "Fidèle", discountByName: "Awa", sellerName: "Kouamé" }), "", new Map());
    expect(event).toMatchObject({ kind: "discount", who: "Awa", amount: 200 });
  });

  test("seule une sortie de stock est montrée, avec une charge utile étrange sans plantage", () => {
    expect(describeEvent(row("stock.adjustment", { baseDelta: 5 }), "", new Map())).toBeNull();
    expect(describeEvent(row("stock.adjustment", { baseDelta: -3, quantity: 3, unitName: "pièce", productName: "Eau", reason: "casse", sellerName: "Awa" }), "", new Map())?.kind).toBe("stock");
    expect(describeEvent(row("ledger.create", null), "", new Map())).toMatchObject({ kind: "ledger", amount: null });
    expect(describeEvent(row("sale.void", "texte"), "", new Map())?.kind).toBe("void");
  });
});

describe("code réinitialisé", () => {
  test("six chiffres, jamais un code trop simple", () => {
    for (let i = 0; i < 200; i += 1) {
      const pin = generateResetPin();
      expect(pin).toMatch(/^\d{6}$/);
      expect(isWeakPin(pin)).toBe(false);
    }
  });
});

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("administration (Postgres)", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url, max: 5 });
    await ensureSchema(pool);
    await ensureAuthSchema(pool);
  });
  afterAll(async () => { await pool?.end(); });
  beforeEach(async () => { await pool.query("TRUNCATE operations, admin_logins, admin_audit"); });

  const seller = { id: "g1", name: "Awa", role: "owner", active: true, pin: "pbkdf2$ancien", updatedAt: "2026-10-25T08:00:00.000Z", permissions: { discount: false } };
  const push = (id: string, type: string, payload: unknown, at: string) => pushOperations(pool, [{ id, type, payload, createdAt: at, deviceId: "dev" }]);

  test("réinitialiser un code : seul le haché est stocké, l'ancien ne marche plus, les droits restent", async () => {
    await push("s1", "seller.upsert", seller, seller.updatedAt);
    const result = (await adminAction(pool, { action: "resetPin", shopId: "default", sellerId: "g1" })) as { pin: string; name: string };
    expect(result.pin).toMatch(/^\d{6}$/);
    const stored = (await pool.query("SELECT payload FROM operations WHERE type = 'seller.upsert' ORDER BY created_at DESC, id DESC LIMIT 1")).rows[0].payload;
    expect(stored.pin).not.toBe(result.pin);
    expect(await verifyPin(result.pin, stored.pin)).toBe(true);
    expect(stored.pinLength).toBe(6);
    expect(stored.permissions).toEqual({ discount: false });
    const trail = (await pool.query("SELECT action, detail FROM admin_audit")).rows;
    expect(JSON.stringify(trail)).not.toContain(result.pin);
    await expect(adminAction(pool, { action: "resetPin", shopId: "default", sellerId: "inconnu" })).rejects.toThrow(/inconnu/);
  });

  test("les événements sensibles viennent de toutes les boutiques, avec le montant d'une vente annulée", async () => {
    await push("sale1", "sale.create", { id: "sale1", sellerName: "Kouamé", lines: [{ quantity: 2, unitPrice: 500 }] }, "2026-11-30T09:00:00Z");
    await push("void1", "sale.void", { id: "void1", saleId: "sale1", reason: "Erreur", restock: true, sellerName: "Awa" }, "2026-11-30T09:05:00Z");
    await push("disc1", "sale.create", { id: "disc1", discount: 100, grossTotal: 600, discountReason: "Fidèle", discountByName: "Awa", lines: [] }, "2026-11-30T09:10:00Z");
    await push("plain", "sale.create", { id: "plain", lines: [] }, "2026-11-30T09:11:00Z");
    await push("up", "stock.adjustment", { id: "up", baseDelta: 4 }, "2026-11-30T09:12:00Z");
    await push("bad", "sale.create", { id: "bad", discount: "beaucoup" }, "2026-11-30T09:13:00Z");
    const events = ((await adminAction(pool, { action: "sensitive" })) as { events: { id: string; kind: string; amount: number | null }[] }).events;
    expect(events.map((event) => event.kind)).toEqual(["discount", "void"]);
    expect(events[1].amount).toBe(1000);
  });

  test("le journal des connexions compte les échecs récents d'une adresse", async () => {
    await recordAdminLogin(pool, "1.2.3.4", false);
    await recordAdminLogin(pool, "1.2.3.4", false);
    await recordAdminLogin(pool, "5.6.7.8", false);
    await recordAdminLogin(pool, "1.2.3.4", true);
    expect(await recentAdminFailures(pool, "1.2.3.4")).toBe(2);
    const logins = ((await adminAction(pool, { action: "logins" })) as { logins: { ip: string; ok: boolean }[] }).logins;
    expect(logins).toHaveLength(4);
    expect(logins[0]).toMatchObject({ ip: "1.2.3.4", ok: true });
  });
});
