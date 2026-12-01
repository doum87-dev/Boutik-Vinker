import { useState, type ReactNode } from "react";

/**
 * Pagination of an already filtered and sorted list. The page is clamped when the list shrinks
 * (an entry completed, a filter applied), so it never points past the end.
 * The bar is hidden while everything fits on one page of the smallest size.
 */
export function usePaging<T>(items: T[], sizes: number[] = [10, 25, 50, 100], initialSize = 25, label = "Lignes par page", resetKey = ""): { shown: T[]; pager: ReactNode } {
  const [pageSize, setPageSize] = useState(initialSize);
  const [page, setPage] = useState(0);
  // Back to the first page when the caller's filters change (state adjusted during render, no effect needed).
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setPage(0);
  }
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pages - 1);
  const from = current * pageSize;
  const shown = items.slice(from, from + pageSize);
  const pager =
    items.length > Math.min(...sizes) ? (
      <nav className="pager" aria-label="Pagination">
        <span className="muted">{from + 1}–{from + shown.length} sur {items.length}</span>
        <div className="pager-ctl">
          <button type="button" onClick={() => setPage(current - 1)} disabled={current === 0} aria-label="Page précédente">‹</button>
          <span>Page {current + 1} / {pages}</span>
          <button type="button" onClick={() => setPage(current + 1)} disabled={current >= pages - 1} aria-label="Page suivante">›</button>
        </div>
        <select aria-label={label} value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(0); }}>
          {sizes.map((size) => <option key={size} value={size}>{size} / page</option>)}
        </select>
      </nav>
    ) : null;
  return { shown, pager };
}
