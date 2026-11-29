import { useState } from "react";
import { abidjanDateISO } from "../domain/dates";
import { createId } from "../domain/id";
import { formatFcfa } from "../domain/money";
import { ADJUSTMENT_REASONS, type AdjustmentReason, type Product, type StockAdjustmentInput } from "../domain/types";
import { formatQty, roundQty, formatQtyUnit } from "../domain/units";
import { validateAdjustment } from "../domain/validate";
import { saveAdjustment } from "../db/repository";

/** Reasons offered here: "comptage" comes only from a physical count. */
const REASONS = ADJUSTMENT_REASONS.filter((reason) => reason.id !== "comptage");

export function StockOut({ products, seller, onClose }: { products: Product[]; seller: { id: string; name: string }; onClose: () => void }) {
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const product = products.find((item) => item.id === productId);
  const [unitId, setUnitId] = useState(product?.units[0]?.id ?? "");
  const unit = product?.units.find((item) => item.id === unitId) ?? product?.units[0];
  const [reason, setReason] = useState<AdjustmentReason>("casse");
  const [direction, setDirection] = useState<"out" | "in">("out");
  const [quantity, setQuantity] = useState("1");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const qty = Number(quantity.replace(",", "."));
  const sign = reason === "correction" && direction === "in" ? 1 : -1;
  const baseDelta = product && unit && qty > 0 ? roundQty(sign * qty * unit.factor) : 0;
  const after = product ? roundQty(product.stockBase + baseDelta) : 0;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!product || !unit) return;
    const input: StockAdjustmentInput = {
      id: createId(),
      createdAt: new Date().toISOString(),
      businessDate: abidjanDateISO(),
      productId: product.id,
      productName: product.name,
      reason,
      baseDelta,
      quantity: qty,
      unitName: unit.name,
      factor: unit.factor,
      note: note.trim(),
      sellerId: seller.id,
      sellerName: seller.name,
    };
    const message = validateAdjustment(input);
    if (message) {
      setError(message);
      return;
    }
    setBusy(true);
    try {
      await saveAdjustment(input);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Enregistrement impossible.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="out-title" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void save(event)}>
        <h2 id="out-title">Sortie de stock</h2>
        <label className="field">
          <span>Produit</span>
          <select aria-label="Produit" value={productId} onChange={(event) => {
            const next = products.find((item) => item.id === event.target.value);
            setProductId(event.target.value);
            setUnitId(next?.units[0]?.id ?? "");
          }}>
            {products.map((item) => <option key={item.id} value={item.id}>{item.name} ({formatQtyUnit(item.stockBase, item.baseUnitName)})</option>)}
          </select>
        </label>
        <label className="field">
          <span>Motif</span>
          <select aria-label="Motif" value={reason} onChange={(event) => setReason(event.target.value as AdjustmentReason)}>
            {REASONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        {reason === "correction" && (
          <div className="chips" role="group" aria-label="Sens de la correction" style={{ marginBottom: 8 }}>
            <button type="button" className={direction === "out" ? "chip on" : "chip"} onClick={() => setDirection("out")}>Retirer</button>
            <button type="button" className={direction === "in" ? "chip on" : "chip"} onClick={() => setDirection("in")}>Ajouter</button>
          </div>
        )}
        <div className="form-grid two">
          <label className="field">
            <span>Unité</span>
            <select aria-label="Unité" value={unit?.id ?? ""} onChange={(event) => setUnitId(event.target.value)}>
              {product?.units.map((item) => <option key={item.id} value={item.id}>{item.name} (×{formatQty(item.factor)})</option>)}
            </select>
          </label>
          <label className="field"><span>Quantité</span><input aria-label="Quantité" type="number" min="0" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></label>
        </div>
        <label className="field"><span>Note (facultatif)</span><input value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} placeholder="Ex. cartons tombés au déchargement" /></label>
        {product && baseDelta !== 0 && (
          <p className="muted">
            Stock après : {formatQtyUnit(after, product.baseUnitName)}
            {product.avgCost > 0 && <> · valeur {sign < 0 ? "perdue" : "ajoutée"} : {formatFcfa(Math.abs(baseDelta) * product.avgCost)}</>}
          </p>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button className="primary" type="submit" disabled={busy || !product}>{busy ? "Enregistrement…" : "Enregistrer la sortie"}</button>
          <button type="button" className="text-btn" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </div>
  );
}
