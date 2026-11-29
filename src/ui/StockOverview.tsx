import { useMemo, useState } from "react";
import { inventoryOverview, stockStatus, type StockStatus } from "../domain/inventory";
import { formatFcfa } from "../domain/money";
import type { Product } from "../domain/types";
import { formatQtyUnit } from "../domain/units";

type Filter = "all" | "out" | "low";

const ORDER: Record<StockStatus, number> = { out: 0, low: 1, ok: 2 };

export function StockOverview({ products }: { products: Product[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const overview = useMemo(() => inventoryOverview(products), [products]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products
      .filter((product) => !product.archived)
      .filter((product) => filter === "all" || stockStatus(product) === filter)
      .filter((product) => !needle || product.name.toLowerCase().includes(needle))
      .sort((a, b) => ORDER[stockStatus(a)] - ORDER[stockStatus(b)] || a.name.localeCompare(b.name, "fr"));
  }, [products, filter, query]);

  return (
    <div>
      <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
        <div className="hero-stat">
          <p>Valeur du stock</p>
          <strong>{formatFcfa(overview.value)}</strong>
          <span className="muted">au coût moyen</span>
        </div>
        <button type="button" className="hero-stat" style={{ textAlign: "left", minHeight: 0 }} onClick={() => setFilter(filter === "out" ? "all" : "out")} aria-pressed={filter === "out"}>
          <p>Ruptures</p>
          <strong>{overview.out.length}</strong>
        </button>
        <button type="button" className="hero-stat" style={{ textAlign: "left", minHeight: 0 }} onClick={() => setFilter(filter === "low" ? "all" : "low")} aria-pressed={filter === "low"}>
          <p>Stock bas</p>
          <strong>{overview.low.length}</strong>
        </button>
      </div>
      {overview.unknownCost.length > 0 && (
        <p className="muted" style={{ marginBottom: 8 }}>
          {overview.unknownCost.length} produit{overview.unknownCost.length > 1 ? "s" : ""} en stock sans coût connu : {overview.unknownCost.length > 1 ? "non comptés" : "non compté"} dans la valeur.
        </p>
      )}
      <div className="toolbar">
        <input className="search" type="search" aria-label="Filtrer les produits" placeholder="Filtrer" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="chips" style={{ marginBottom: 8 }}>
        {(["all", "out", "low"] as const).map((item) => (
          <button key={item} type="button" className={filter === item ? "chip on" : "chip"} onClick={() => setFilter(item)}>
            {item === "all" ? "Tous" : item === "out" ? "Ruptures" : "Stock bas"}
          </button>
        ))}
      </div>
      {rows.length === 0 && <p className="muted">Aucun produit.</p>}
      {rows.map((product) => {
        const status = stockStatus(product);
        const known = product.avgCost > 0;
        return (
          <div key={product.id} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
            <div>
              <strong>{product.name}</strong>
              <div className="muted">
                {product.category} · coût moyen {known ? `${formatFcfa(product.avgCost)} / ${product.baseUnitName}` : "inconnu"}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div>
                <strong>{formatQtyUnit(product.stockBase, product.baseUnitName)}</strong>{" "}
                {status === "out" && <span className="badge danger">Rupture</span>}
                {status === "low" && <span className="badge warn">Stock bas</span>}
              </div>
              <div className="muted">{known && product.stockBase > 0 ? formatFcfa(product.stockBase * product.avgCost) : "—"}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
