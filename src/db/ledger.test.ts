import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { setDeviceRole } from "../sync/config";
import { dayTotals } from "../domain/closing";
import { summarize } from "../domain/dashboard";
import { loanBalances, treasury } from "../domain/ledger";
import type { LedgerEntry, LedgerEntryInput, LedgerVoidInput, Seller, Settings } from "../domain/types";
import { db } from "./db";
import { clearAll, expectSameAsReplay } from "./projectionKit";
import { changeLedgerKind, commitOperations, op, rebuildProjections, saveLedgerEntry, saveLedgerVoid } from "./repository";

const at = (seconds: number) => new Date(Date.UTC(2026, 9, 1, 8, 0, 0) + seconds * 1000).toISOString();
const owner: Seller = { id: "owner", name: "Awa", pin: "x", role: "owner", active: true, updatedAt: at(0) } as Seller;
const till: Seller = { id: "till1", name: "Kouamé", pin: "x", role: "seller", active: true, updatedAt: at(0) } as Seller;
const settings: Settings = { id: "main", storeName: "Test", creditEnabled: true, expiryAlertDays: 7, updatedAt: at(0) };

const line = (id: string, seconds: number, extra: Partial<LedgerEntryInput> = {}): LedgerEntryInput => ({
  id, createdAt: at(seconds), date: "2026-10-01", kind: "expense", amount: 15000, paymentMethod: "especes", category: "Transport", label: "Livraison", party: "", sellerId: "owner", sellerName: "Awa", ...extra,
});
const cancel = (id: string, entryId: string, seconds: number, extra: Partial<LedgerVoidInput> = {}): LedgerVoidInput => ({ id, createdAt: at(seconds), entryId, reason: "Erreur de saisie", sellerId: "owner", sellerName: "Awa", ...extra });

beforeEach(async () => {
  await clearAll();
  setDeviceRole(null);
  await commitOperations([op("settings.upsert", settings, at(0), "set"), op("seller.upsert", owner, at(0), "so"), op("seller.upsert", till, at(0), "st")]);
});
afterEach(() => setDeviceRole(null));

describe("dépenses, fonds et prêts", () => {
  test("une dépense est enregistrée et reste cohérente avec le rejeu", async () => {
    await saveLedgerEntry(line("d1", 10));
    expect((await db.ledger.get("d1"))?.amount).toBe(15000);
    await expectSameAsReplay();
  });

  test("seul le gérant enregistre, et rien n'est écrit sinon", async () => {
    const before = await db.operations.count();
    await expect(saveLedgerEntry(line("d1", 10, { sellerId: "till1", sellerName: "Kouamé" }))).rejects.toThrow(/Seul le gérant/);
    expect(await db.operations.count()).toBe(before);
  });

  test("un gérant à qui l'administrateur a retiré les dépenses ne peut plus en saisir ni en annuler", async () => {
    await saveLedgerEntry(line("d0", 5));
    await commitOperations([op("seller.upsert", { ...owner, permissions: { expenses: false }, updatedAt: at(1) }, at(1), "so2")]);
    await expect(saveLedgerEntry(line("d1", 10))).rejects.toThrow(/administrateur/);
    await expect(saveLedgerVoid(cancel("v1", "d0", 20))).rejects.toThrow(/administrateur/);
    expect(await db.ledger.count()).toBe(1);
  });

  test("les droits fins : on peut ajouter sans pouvoir annuler, et chaque type a le sien", async () => {
    const restrict = (permissions: object, seconds: number) => commitOperations([op("seller.upsert", { ...owner, permissions, updatedAt: at(seconds) }, at(seconds), `so${seconds}`)]);
    await restrict({ fundsAdd: false, loansAdd: false, expenseVoid: false }, 1);
    await saveLedgerEntry(line("d1", 10)); // dépense : permise
    await expect(saveLedgerEntry(line("c1", 11, { kind: "capital", category: "" }))).rejects.toThrow(/administrateur/);
    await expect(saveLedgerEntry(line("l1", 12, { kind: "loan", category: "", party: "Moussa" }))).rejects.toThrow(/administrateur/);
    await expect(saveLedgerVoid(cancel("v1", "d1", 20))).rejects.toThrow(/administrateur/); // annuler une dépense : retiré
    await restrict({ loanPay: false, loansVoid: false }, 2);
    await saveLedgerEntry(line("l2", 30, { kind: "loan", category: "", party: "Moussa", amount: 50000 }));
    await expect(saveLedgerEntry(line("p1", 31, { kind: "loan_payment", category: "", loanId: "l2", amount: 1000 }))).rejects.toThrow(/administrateur/);
    await expect(saveLedgerVoid(cancel("v2", "l2", 32))).rejects.toThrow(/administrateur/);
    await saveLedgerVoid(cancel("v3", "d1", 33)); // annuler une dépense : de nouveau permis
    await expectSameAsReplay();
  });

  test("refuse un montant nul, une catégorie inconnue et un prêt sans prêteur", async () => {
    await expect(saveLedgerEntry(line("d1", 10, { amount: 0 }))).rejects.toThrow(/montant/);
    await expect(saveLedgerEntry(line("d2", 11, { category: "Cadeaux" }))).rejects.toThrow(/catégorie/);
    await expect(saveLedgerEntry(line("d3", 12, { kind: "loan", category: "", party: " " }))).rejects.toThrow(/prête/);
  });

  test("annuler garde la ligne, la marque et la sort des totaux", async () => {
    await saveLedgerEntry(line("d1", 10));
    await saveLedgerVoid(cancel("v1", "d1", 20));
    const saved = await db.ledger.get("d1");
    expect(saved?.voided).toMatchObject({ reason: "Erreur de saisie", byName: "Awa" });
    await expect(saveLedgerVoid(cancel("v2", "d1", 30))).rejects.toThrow(/déjà annulée/);
    expect(treasury(await db.ledger.toArray()).expenses).toBe(0);
    await expectSameAsReplay();
  });

  test("une annulation dont l'horloge est en retard attend sa ligne au rejeu", async () => {
    // Arrivées par la synchronisation : elles sont dans le journal sans passer par les contrôles locaux.
    await db.operations.bulkAdd([op("ledger.void", cancel("v1", "d1", 5), at(5), "v1"), op("ledger.create", line("d1", 10), at(10), "d1")].map((item) => ({ ...item, synced: true, seq: null })));
    await rebuildProjections();
    expect((await db.ledger.get("d1"))?.voided?.id).toBe("v1");
    await expectSameAsReplay();
  });

  test("un prêt se rembourse par échéances, sans dépasser le reste", async () => {
    await saveLedgerEntry(line("l1", 10, { kind: "loan", category: "", amount: 100000, party: "Tonton Moussa", label: "" }));
    await saveLedgerEntry(line("p1", 20, { kind: "loan_payment", category: "", amount: 30000, party: "Tonton Moussa", loanId: "l1" }));
    expect(loanBalances(await db.ledger.toArray())[0]).toMatchObject({ paid: 30000, remaining: 70000 });
    await expect(saveLedgerEntry(line("p2", 30, { kind: "loan_payment", category: "", amount: 80000, loanId: "l1" }))).rejects.toThrow(/dépasse/);
    await expect(saveLedgerEntry(line("p3", 31, { kind: "loan_payment", category: "", amount: 1000, loanId: "inconnu" }))).rejects.toThrow(/introuvable/);
    await expect(saveLedgerVoid(cancel("v1", "l1", 40))).rejects.toThrow(/remboursé en partie/);
    await saveLedgerVoid(cancel("v2", "p1", 41));
    await saveLedgerVoid(cancel("v3", "l1", 42));
    expect(treasury(await db.ledger.toArray()).owed).toBe(0);
    await expectSameAsReplay();
  });

  test("le pointage attend moins d'espèces après une dépense, et plus après un apport", async () => {
    const all: LedgerEntry[] = [
      { ...line("d1", 10), kind: "expense", amount: 15000 },
      { ...line("c1", 11), kind: "capital", category: "", amount: 50000 },
      { ...line("w1", 12), paymentMethod: "wave", amount: 2000 },
      { ...line("old", 13), date: "2026-09-30", amount: 999 },
      { ...line("gone", 14), amount: 700, voided: { id: "v", at: at(15), reason: "x", byId: "owner", byName: "Awa" } },
    ];
    const totals = dayTotals([], [], "2026-10-01", all);
    expect(totals.methods.find((item) => item.method === "especes")?.expected).toBe(35000);
    expect(totals.methods.find((item) => item.method === "wave")?.expected).toBe(-2000);
  });

  test("le bénéfice net retire les dépenses de la période, jamais dans la vue d'un vendeur", () => {
    const now = new Date(at(100));
    const entries: LedgerEntry[] = [line("d1", 10), { ...line("d2", 11), date: "2026-09-30", amount: 4000 }];
    const base = { sales: [], products: [], lots: [], sellers: [], period: "today" as const, now, expiryAlertDays: 7, ledger: entries };
    const mine = summarize(base);
    expect(mine.expenses.total).toBe(15000);
    expect(mine.netProfit).toBe(-15000);
    expect(mine.previousNetProfit).toBe(-4000);
    expect(summarize({ ...base, sellerId: "till1" }).expenses.total).toBe(0);
  });

  test("changer le type d'une ligne : l'ancienne est annulée, la nouvelle compte comme dépense", async () => {
    await saveLedgerEntry(line("c1", 10, { kind: "capital", category: "", label: "Loyer", amount: 40000 }));
    await changeLedgerKind("c1", "expense", "Loyer", "Loyer", owner);
    const rows = await db.ledger.toArray();
    expect(rows).toHaveLength(2);
    expect((await db.ledger.get("c1"))?.voided?.reason).toMatch(/Fonds injecté → Dépense/);
    const fresh = rows.find((row) => row.id !== "c1");
    expect(fresh).toMatchObject({ kind: "expense", category: "Loyer", amount: 40000, date: "2026-10-01" });
    expect(fresh?.voided).toBeUndefined();
    expect(treasury(rows).owed).toBe(0);
    await expect(changeLedgerKind("c1", "expense", "Loyer", "Loyer", owner)).rejects.toThrow(/déjà annulée/);
    await expectSameAsReplay();
  });

  test("changer le type sans le droit d'ajouter ce type n'écrit rien", async () => {
    await saveLedgerEntry(line("c1", 10, { kind: "capital", category: "", label: "Loyer" }));
    await commitOperations([op("seller.upsert", { ...owner, permissions: { expenseAdd: false }, updatedAt: at(1) }, at(1), "so2")]);
    await expect(changeLedgerKind("c1", "expense", "Loyer", "Loyer", owner)).rejects.toThrow(/administrateur/);
    expect(await db.ledger.count()).toBe(1);
    expect((await db.ledger.get("c1"))?.voided).toBeUndefined();
  });
});
