import { inPeriod } from "./dates";
import type { PermissionId } from "./permissions";
import { PAYMENT_METHODS, type LedgerEntry, type LedgerEntryInput, type LedgerKind, type LedgerVoidInput } from "./types";

/** Charges of the shop. Stock bought for resale is not here: it is already recorded by the stock entries. */
export const EXPENSE_CATEGORIES = ["Loyer", "Électricité et eau", "Salaires", "Transport", "Entretien et réparations", "Emballages", "Communication", "Impôts et taxes", "Autres"] as const;

export const LEDGER_KINDS: { id: LedgerKind; label: string; help: string }[] = [
  { id: "expense", label: "Dépense", help: "Loyer, salaire, transport…" },
  { id: "capital", label: "Fonds injecté", help: "Argent que vous mettez dans la boutique" },
  { id: "loan", label: "Prêt reçu", help: "Argent emprunté, à rembourser" },
  { id: "loan_payment", label: "Remboursement de prêt", help: "Une échéance payée" },
];

export function ledgerKindLabel(kind: LedgerKind): string {
  return LEDGER_KINDS.find((item) => item.id === kind)?.label ?? kind;
}

/** +1 when the money comes into the shop, −1 when it goes out. */
export function ledgerDirection(kind: LedgerKind): 1 | -1 {
  return kind === "capital" || kind === "loan" ? 1 : -1;
}

export const LEDGER_LABEL_MAX = 120;

export function validateLedgerEntry(input: LedgerEntryInput): string | null {
  if (!input.id) return "Ligne invalide.";
  if (!LEDGER_KINDS.some((item) => item.id === input.kind)) return "Type invalide.";
  if (!Number.isInteger(input.amount) || input.amount <= 0) return "Indiquez un montant en francs, supérieur à 0.";
  if (!PAYMENT_METHODS.some((item) => item.id === input.paymentMethod)) return "Choisissez comment l'argent a circulé.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date ?? "")) return "Date invalide.";
  if (input.kind === "expense" && !(EXPENSE_CATEGORIES as readonly string[]).includes(input.category)) return "Choisissez une catégorie.";
  if (input.kind === "expense" && !input.label.trim()) return "Décrivez la dépense.";
  if (input.kind === "loan" && !input.party.trim()) return "Indiquez qui vous prête l'argent.";
  if (input.kind === "loan_payment" && !input.loanId) return "Choisissez le prêt remboursé.";
  if (input.label.length > LEDGER_LABEL_MAX || input.party.length > LEDGER_LABEL_MAX) return "Le texte est trop long.";
  if (!input.sellerId || !input.sellerName) return "Ligne à enregistrer par le gérant.";
  return null;
}

export function validateLedgerVoid(input: LedgerVoidInput): string | null {
  if (!input.id || !input.entryId) return "Ligne introuvable.";
  const reason = input.reason.trim();
  if (reason.length < 3) return "Indiquez le motif de l'annulation.";
  if (reason.length > 200) return "Le motif est trop long (200 caractères maximum).";
  if (!input.sellerId || !input.sellerName) return "L'annulation doit être faite par le gérant.";
  return null;
}

/** The timestamp a ledger line is placed at when it is compared with a period (the start of its day). */
export function ledgerStamp(entry: Pick<LedgerEntry, "date">): string {
  return `${entry.date}T00:00:00.000Z`;
}

export function liveLedger(entries: LedgerEntry[]): LedgerEntry[] {
  return entries.filter((entry) => !entry.voided);
}

export interface ExpenseSummary {
  total: number;
  byCategory: { category: string; total: number }[];
}

/** The charges of a period, cancelled ones left out. */
export function summarizeExpenses(entries: LedgerEntry[], range: { from: string; to: string }): ExpenseSummary {
  const byCategory = new Map<string, number>();
  let total = 0;
  for (const entry of entries) {
    if (entry.voided || entry.kind !== "expense" || !inPeriod(ledgerStamp(entry), range)) continue;
    total += entry.amount;
    byCategory.set(entry.category, (byCategory.get(entry.category) ?? 0) + entry.amount);
  }
  return { total, byCategory: [...byCategory].map(([category, sum]) => ({ category, total: sum })).sort((a, b) => b.total - a.total) };
}

export interface LoanBalance {
  loan: LedgerEntry;
  paid: number;
  remaining: number;
}

/** Every loan with what has been paid back so far. */
export function loanBalances(entries: LedgerEntry[]): LoanBalance[] {
  const paid = new Map<string, number>();
  for (const entry of entries) {
    if (entry.voided || entry.kind !== "loan_payment" || !entry.loanId) continue;
    paid.set(entry.loanId, (paid.get(entry.loanId) ?? 0) + entry.amount);
  }
  return entries
    .filter((entry) => entry.kind === "loan" && !entry.voided)
    .map((loan) => ({ loan, paid: paid.get(loan.id) ?? 0, remaining: loan.amount - (paid.get(loan.id) ?? 0) }))
    .sort((a, b) => (a.loan.date < b.loan.date ? 1 : -1));
}

export interface Treasury {
  capital: number;
  loans: number;
  loanPayments: number;
  expenses: number;
  /** Still owed on loans. */
  owed: number;
}

/** Money put in and taken out through the ledger, since the beginning. */
export function treasury(entries: LedgerEntry[]): Treasury {
  const result: Treasury = { capital: 0, loans: 0, loanPayments: 0, expenses: 0, owed: 0 };
  for (const entry of entries) {
    if (entry.voided) continue;
    if (entry.kind === "capital") result.capital += entry.amount;
    else if (entry.kind === "loan") result.loans += entry.amount;
    else if (entry.kind === "loan_payment") result.loanPayments += entry.amount;
    else result.expenses += entry.amount;
  }
  result.owed = result.loans - result.loanPayments;
  return result;
}

/** The right needed to add a line of this kind. */
export function addPermission(kind: LedgerKind): PermissionId {
  return kind === "expense" ? "expenseAdd" : kind === "capital" ? "fundsAdd" : kind === "loan" ? "loansAdd" : "loanPay";
}

/** The right needed to cancel a line of this kind (a loan and its instalments go together). */
export function voidPermission(kind: LedgerKind): PermissionId {
  return kind === "expense" ? "expenseVoid" : kind === "capital" ? "fundsVoid" : "loansVoid";
}
