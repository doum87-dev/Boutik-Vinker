import { useMemo, useState } from "react";
import { formatDateTimeFr } from "../domain/dates";
import { buildMovements, type MovementKind } from "../domain/inventory";
import type { Product, Sale, StockAdjustment, StockEntry } from "../domain/types";
import { formatQtyUnit } from "../domain/units";

type Filter = "all" | MovementKind;

const PAGE = 60;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Tout" },
  { id: "entry", label: "Entrées" },
  { id: "adjustment", label: "Sorties et ajustements" },
  { id: "sale", label: "Ventes" },
];

export function StockMovements({ products, entries, adjustments, sales }: { products: Product[]; entries: StockEntry[]; adjustments: StockAdjustment[]; sales: Sale[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [productId, setProductId] = useState("");
  const [shown, setShown] = useState(PAGE);

  const unitOf = useMemo(() => new Map(products.map((product) => [product.id, product.baseUnitName])), [products]);
  const movements = useMemo(() => buildMovements({ entries, adjustments, sales }), [entries, adjustments, sales]);
  const filtered = movements.filter((item) => (filter === "all" || item.kind === filter) && (!productId || item.productId === productId));

  return (
    <div>
      <div className="chips" style={{ marginBottom: 8 }}>
        {FILTERS.map((item) => (
          <button key={item.id} type="button" className={filter === item.id ? "chip on" : "chip"} onClick={() => { setFilter(item.id); setShown(PAGE); }}>
            {item.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Produit</span>
        <select aria-label="Produit" value={productId} onChange={(event) => { setProductId(event.target.value); setShown(PAGE); }}>
          <option value="">Tous les produits</option>
          {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select>
      </label>
      {filtered.length === 0 && <p className="muted">Aucun mouvement.</p>}
      {filtered.slice(0, shown).map((item) => (
        <div key={item.id} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <strong>{item.productName}</strong>
            <div className="muted">
              {formatDateTimeFr(item.at)} · {item.label}
              {item.detail ? ` · ${item.detail}` : ""} · {item.sellerName}
            </div>
          </div>
          <strong style={{ color: item.baseDelta < 0 ? "var(--danger)" : "var(--ok)" }}>
            {item.baseDelta > 0 ? "+" : "−"}{formatQtyUnit(Math.abs(item.baseDelta), unitOf.get(item.productId) ?? "")}
          </strong>
        </div>
      ))}
      {filtered.length > shown && (
        <button type="button" className="ghost" style={{ marginTop: 10 }} onClick={() => setShown((count) => count + PAGE)}>
          Afficher plus ({filtered.length - shown})
        </button>
      )}
    </div>
  );
}
