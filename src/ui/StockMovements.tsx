import { useMemo, useState } from "react";
import { formatDateTimeFr } from "../domain/dates";
import { buildMovements, type MovementKind } from "../domain/inventory";
import type { Product, Sale, StockAdjustment, StockEntry } from "../domain/types";
import { formatQtyUnit } from "../domain/units";
import { movementRows } from "../domain/stockExport";
import { ExcelButton } from "./ExcelButton";
import { usePaging } from "./Pager";

type Filter = "all" | MovementKind;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Tout" },
  { id: "entry", label: "Entrées" },
  { id: "adjustment", label: "Sorties et ajustements" },
  { id: "sale", label: "Ventes" },
  { id: "void", label: "Annulations" },
];

export function StockMovements({ products, entries, adjustments, sales }: { products: Product[]; entries: StockEntry[]; adjustments: StockAdjustment[]; sales: Sale[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [productId, setProductId] = useState("");

  const unitOf = useMemo(() => new Map(products.map((product) => [product.id, product.baseUnitName])), [products]);
  const movements = useMemo(() => buildMovements({ entries, adjustments, sales }), [entries, adjustments, sales]);
  const filtered = useMemo(
    () => movements.filter((item) => (filter === "all" || item.kind === filter) && (!productId || item.productId === productId)),
    [movements, filter, productId],
  );
  const { shown, pager } = usePaging(filtered, [25, 50, 100, 200], 50, "Mouvements par page", `${filter}|${productId}`);

  return (
    <div>
      <div className="actions movements-bar" style={{ marginBottom: 8, justifyContent: "space-between", alignItems: "center" }}>
        <div className="chips chips-scroll" style={{ marginBottom: 0 }}>
        {FILTERS.map((item) => (
          <button key={item.id} type="button" className={filter === item.id ? "chip on" : "chip"} onClick={() => setFilter(item.id)}>
            {item.label}
          </button>
        ))}
        </div>
        <ExcelButton rows={() => movementRows(filtered, unitOf)} sheet="Mouvements" file="mouvements" disabled={filtered.length === 0} title="Exporte les mouvements affichés (selon les filtres) au format Excel" />
      </div>
      <label className="field">
        <span>Produit</span>
        <select aria-label="Produit" value={productId} onChange={(event) => setProductId(event.target.value)}>
          <option value="">Tous les produits</option>
          {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select>
      </label>
      {filtered.length === 0 && <p className="muted">Aucun mouvement.</p>}
      {shown.map((item) => (
        <div key={item.id} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <strong>{item.productName}</strong>
            <div className="muted">
              <span className="d-long">{formatDateTimeFr(item.at)}</span><span className="d-short">{formatDateTimeFr(item.at).slice(0, 5)} {formatDateTimeFr(item.at).slice(-5)}</span> · {item.label}
              {item.detail ? ` · ${item.detail}` : ""} · {item.sellerName}
            </div>
          </div>
          <strong style={{ color: item.baseDelta < 0 ? "var(--danger)" : "var(--ok)" }}>
            {item.baseDelta > 0 ? "+" : "−"}{formatQtyUnit(Math.abs(item.baseDelta), unitOf.get(item.productId) ?? "")}
          </strong>
        </div>
      ))}
      {pager}
    </div>
  );
}
