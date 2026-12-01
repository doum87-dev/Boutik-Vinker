import { ledgerDirection } from "./ledger";
import { PAYMENT_METHODS, type CashMethod, type LedgerEntry, type Repayment, type Sale } from "./types";

export interface MethodTotal {
  method: CashMethod;
  /** What the till or the mobile account should have received that day. */
  expected: number;
  count: number;
}

export interface DayTotals {
  date: string;
  methods: MethodTotal[];
  /** Mobile money sales of the day, to tick against the operator's statement. */
  mobileSales: Sale[];
}

const MOBILE: CashMethod[] = ["orange_money", "mtn_momo", "moov_money", "wave"];

export function isMobileMethod(method: string): method is CashMethod {
  return (MOBILE as string[]).includes(method);
}

/**
 * What should be in the till or the mobile account at the end of a day, per payment method: paid sales,
 * credit repayments, plus the ledger (money put in or borrowed counts, expenses and loan instalments are taken out).
 * Credit sales bring nothing in. The day is the date of the creation timestamp (Abidjan is UTC+0).
 */
export function dayTotals(sales: Sale[], repayments: Repayment[], date: string, ledger: LedgerEntry[] = []): DayTotals {
  const totals = new Map<CashMethod, MethodTotal>(PAYMENT_METHODS.map((method) => [method.id, { method: method.id, expected: 0, count: 0 }]));
  const mobileSales: Sale[] = [];
  for (const sale of sales) {
    if (sale.voided || sale.createdAt.slice(0, 10) !== date || sale.paymentMethod === "credit") continue;
    const entry = totals.get(sale.paymentMethod);
    if (!entry) continue;
    entry.expected += sale.total;
    entry.count += 1;
    if (isMobileMethod(sale.paymentMethod)) mobileSales.push(sale);
  }
  for (const repayment of repayments) {
    if (repayment.createdAt.slice(0, 10) !== date) continue;
    const entry = totals.get(repayment.paymentMethod);
    if (!entry) continue;
    entry.expected += repayment.amount;
    entry.count += 1;
  }
  for (const entry of ledger) {
    if (entry.voided || entry.date !== date) continue;
    const total = totals.get(entry.paymentMethod);
    if (!total) continue;
    total.expected += ledgerDirection(entry.kind) * entry.amount;
    total.count += 1;
  }
  mobileSales.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  return { date, methods: [...totals.values()], mobileSales };
}

/** counted − expected. Negative means money is missing. */
export function closingGap(expected: number, counted: number | null): number | null {
  return counted === null ? null : counted - expected;
}
