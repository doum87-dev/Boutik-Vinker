import { useMemo, useState } from "react";
import { usePersistedFlag, wideScreen } from "./persisted";
import { Link } from "react-router-dom";
import { inventoryOverview, stockStatus, type StockStatus } from "../domain/inventory";
import { formatFcfa } from "../domain/money";
import type { Product } from "../domain/types";
import { formatQtyUnit } from "../domain/units";
import { stockRows } from "../domain/stockExport";
import { ExcelButton } from "./ExcelButton";
import { usePaging } from "./Pager";

type Filter = "all" | "out" | "low";

const ORDER: Record<StockStatus, number> = { out: 0, low: 1, ok: 2 };

export function StockOverview({ products }: { products: Product[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [showCategories, toggleCategories] = usePersistedFlag("boutik-stock-categories", wideScreen());
  const overview = useMemo(() => inventoryOverview(products), [products]);
  const costKnown = overview.value > 0;
  const partial = overview.unknownCost.length > 0;
  const margin = overview.retailKnownCost - overview.value;

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products
      .filter((product) => !product.archived)
      .filter((product) => filter === "all" || stockStatus(product) === filter)
      .filter((product) => !needle || product.name.toLowerCase().includes(needle))
      .sort((a, b) => ORDER[stockStatus(a)] - ORDER[stockStatus(b)] || a.name.localeCompare(b.name, "fr"));
  }, [products, filter, query]);

  const { shown, pager } = usePaging(rows, [10, 25, 50, 100], 25, "Lignes par page", `${filter}|${query}`);

  return (
    <div>
      <div className="stats stock-stats">
        <div className="hero-stat">
          <p>Coût total du stock</p>
          <strong>{costKnown ? formatFcfa(overview.value) : "Inconnu"}</strong>
          <span className="muted">{costKnown ? (partial ? "partiel : prix d'achat manquants" : "au coût moyen (CUMP)") : "aucun prix d'achat saisi"}</span>
        </div>
        <div className="hero-stat">
          <p>Valeur de vente</p>
          <strong>{formatFcfa(overview.retailValue)}</strong>
          <span className="muted">si tout est vendu au prix actuel</span>
        </div>
        <div className="hero-stat profit">
          <p>Marge potentielle</p>
          <strong>{costKnown ? formatFcfa(margin) : "—"}</strong>
          <span>{costKnown && overview.retailKnownCost > 0 ? `${Math.round((margin / overview.retailKnownCost) * 100)} % de marge${partial ? " (produits au coût connu)" : ""}` : "dès que les coûts sont connus"}</span>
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
          {overview.unknownCost.length} produit{overview.unknownCost.length > 1 ? "s" : ""} en stock sans coût connu : {overview.unknownCost.length > 1 ? "non comptés" : "non compté"} dans le coût total. <Link to="/stock?onglet=entrees">Saisir les prix d'achat</Link>
        </p>
      )}
      {overview.byCategory.length > 1 && !showCategories && (
        <button type="button" className="text-btn show-blocks" onClick={toggleCategories}>Afficher le coût du stock par catégorie</button>
      )}
      {overview.byCategory.length > 1 && showCategories && (
        <section className="card" aria-label="Coût du stock par catégorie" style={{ marginBottom: 10 }}>
          <div className="row-between"><h3>Coût du stock par catégorie</h3><button type="button" className="text-btn" onClick={toggleCategories}>Masquer</button></div>
          {overview.byCategory.map((item) => (
            <div className="bar-row" key={item.name}>
              <span>{item.name}</span>
              <strong>{formatFcfa(item.value)}</strong>
              <div className="bar" aria-hidden="true"><span style={{ width: `${(item.value / overview.byCategory[0].value) * 100}%` }} /></div>
            </div>
          ))}
        </section>
      )}
      <div className="toolbar">
        <ExcelButton rows={() => stockRows(rows)} sheet="Stock" file="stock" disabled={rows.length === 0} title="Exporte les produits affichés (selon le filtre) au format Excel" />
        <input className="search" type="search" aria-label="Filtrer les produits" placeholder="Filtrer" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="chips chips-scroll" style={{ marginBottom: 8 }}>
        {(["all", "out", "low"] as const).map((item) => (
          <button key={item} type="button" className={filter === item ? "chip on" : "chip"} onClick={() => setFilter(item)}>
            {item === "all" ? "Tous" : item === "out" ? "Ruptures" : "Stock bas"}
          </button>
        ))}
      </div>
      {rows.length === 0 && <p className="muted">Aucun produit.</p>}
      {shown.map((product) => {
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
      {pager}
    </div>
  );
}
