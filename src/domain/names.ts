import { normalizeText } from "./importProducts";

function distance(a: string, b: string): number {
  if (a === b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** Names that are the same ignoring case, accents and spaces, or one or two typos away on a longer name. */
export function similarNames(name: string, existing: { id: string; name: string }[], excludeId?: string): string[] {
  const key = normalizeText(name);
  if (key.length < 3) return [];
  const allowed = key.length >= 9 ? 2 : key.length >= 5 ? 1 : 0;
  const found: string[] = [];
  for (const product of existing) {
    if (product.id === excludeId) continue;
    const other = normalizeText(product.name);
    if (other === key || (allowed > 0 && distance(key, other) <= allowed)) found.push(product.name);
  }
  return found;
}
