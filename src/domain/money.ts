/** Montants en francs CFA : entiers, milliers séparés par un espace. */

export function roundFcfa(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount);
}

export function lineRevenue(quantity: number, unitPrice: number): number {
  return roundFcfa(quantity * unitPrice);
}

/** 1500 → "1 500 F CFA" */
export function formatFcfa(amount: number): string {
  const rounded = roundFcfa(amount);
  const sign = rounded < 0 ? "-" : "";
  const digits = Math.abs(rounded).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  return `${sign}${grouped}\u00a0F CFA`;
}

export function parseIntegerFcfa(raw: string): number | null {
  const cleaned = raw.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (!cleaned) return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return roundFcfa(value);
}
