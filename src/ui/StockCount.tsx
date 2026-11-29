import { useMemo, useState } from "react";
import { countDifferences } from "../domain/inventory";
import { formatFcfa } from "../domain/money";
import type { Product } from "../domain/types";
import { formatQty, formatQtyUnit } from "../domain/units";
import { saveCount } from "../db/repository";

export function StockCount({ products, seller, onClose }: { products: Product[]; seller: { id: string; name: string }; onClose: () => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ counted: number; adjusted: number } | null>(null);

  const active = useMemo(() => products.filter((product) => !product.archived), [products]);
  const counted = useMemo(() => {
    const result: Record<string, number | null> = {};
    for (const [id, raw] of Object.entries(values)) {
      const text = raw.trim().replace(",", ".");
      result[id] = text === "" ? null : Number(text);
    }
    return result;
  }, [values]);
  const invalid = Object.values(counted).some((value) => value !== null && (!Number.isFinite(value) || value < 0));
  const lines = useMemo(() => countDifferences(active, counted), [active, counted]);
  const gaps = lines.filter((line) => line.delta !== 0);
  const gapValue = gaps.reduce((sum, line) => sum + line.value, 0);
  const needle = query.trim().toLowerCase();
  const visible = active.filter((product) => !needle || product.name.toLowerCase().includes(needle));
  const deltaOf = new Map(lines.map((line) => [line.product.id, line.delta]));

  async function validate() {
    if (invalid) {
      setError("Une quantité comptée est invalide.");
      return;
    }
    if (!lines.length) {
      setError("Saisissez au moins une quantité comptée.");
      return;
    }
    if (gaps.length) {
      const text = `Ajuster le stock de ${gaps.length} produit${gaps.length > 1 ? "s" : ""} (écart de valeur : ${formatFcfa(gapValue)}) ? Les ajustements seront tracés et ne pourront pas être annulés.`;
      if (!window.confirm(text)) return;
    }
    setBusy(true);
    setError(null);
    try {
      setDone(await saveCount(counted, seller, note));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="modal-back" onClick={onClose}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="count-done" onClick={(event) => event.stopPropagation()}>
          <h2 id="count-done">Comptage enregistré</h2>
          <p>{done.counted} produit{done.counted > 1 ? "s" : ""} compté{done.counted > 1 ? "s" : ""}, {done.adjusted} ajusté{done.adjusted > 1 ? "s" : ""}.</p>
          {done.adjusted > 0 && <p className="muted">Chaque écart est dans l'onglet Mouvements, avec le stock attendu et le stock compté.</p>}
          <button type="button" className="primary" onClick={onClose}>Fermer</button>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="count-title" onClick={(event) => event.stopPropagation()} style={{ width: "min(680px, 100%)" }}>
        <h2 id="count-title">Comptage physique</h2>
        <p className="muted">Entrez la quantité réellement comptée, en unité de base. Les produits laissés vides ne sont pas touchés.</p>
        <input className="search" type="search" aria-label="Filtrer les produits" placeholder="Filtrer" value={query} onChange={(event) => setQuery(event.target.value)} style={{ marginBottom: 8 }} />
        <div style={{ maxHeight: "48dvh", overflow: "auto" }}>
          {visible.map((product) => {
            const delta = deltaOf.get(product.id);
            return (
              <div key={product.id} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
                <div>
                  <strong>{product.name}</strong>
                  <div className="muted">
                    En stock : {formatQtyUnit(product.stockBase, product.baseUnitName)}
                    {delta !== undefined && delta !== 0 && <span style={{ color: delta < 0 ? "var(--danger)" : "var(--ok)" }}> · écart {delta > 0 ? "+" : "−"}{formatQty(Math.abs(delta))}</span>}
                    {delta === 0 && " · conforme"}
                  </div>
                </div>
                <input
                  aria-label={`Quantité comptée de ${product.name}`}
                  value={values[product.id] ?? ""}
                  onChange={(event) => setValues((current) => ({ ...current, [product.id]: event.target.value }))}
                  inputMode="decimal"
                  placeholder={product.baseUnitName}
                  style={{ width: 96, minHeight: 36 }}
                />
              </div>
            );
          })}
          {visible.length === 0 && <p className="muted">Aucun produit.</p>}
        </div>
        <label className="field" style={{ marginTop: 8 }}>
          <span>Note (facultatif)</span>
          <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} placeholder="Ex. inventaire de fin de mois" />
        </label>
        <p className="muted" aria-live="polite">
          {lines.length} compté{lines.length > 1 ? "s" : ""} · {gaps.length} écart{gaps.length > 1 ? "s" : ""}
          {gaps.length > 0 && <> · valeur {formatFcfa(gapValue)}</>}
        </p>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="primary" disabled={busy} onClick={() => void validate()}>{busy ? "Enregistrement…" : "Valider le comptage"}</button>
          <button type="button" className="text-btn" onClick={onClose}>Annuler</button>
        </div>
      </div>
    </div>
  );
}
