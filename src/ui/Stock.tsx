import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { receiveStock } from "../domain/costing";
import { abidjanDateISO } from "../domain/dates";
import { createId } from "../domain/id";
import { formatFcfa } from "../domain/money";
import { formatQty } from "../domain/units";
import type { StockEntryInput } from "../domain/types";
import { validateStockEntry } from "../domain/validate";
import { saveStockEntry } from "../db/repository";
import { useEntries, useProducts } from "./hooks";
import { useSession } from "./session";

export function StockPage() {
  const { seller } = useSession();
  const products = useProducts() ?? [];
  const entries = useEntries() ?? [];
  const [open, setOpen] = useState(false);
  if (seller.role !== "owner") return <p>Le réapprovisionnement est réservé au gérant.</p>;
  const recent = entries.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 40);
  const suppliers = [...new Set(entries.map((entry) => entry.supplierName))];

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Réapprovisionnement</h2>
          <p className="lede">Chaque entrée met à jour le stock et le coût moyen.</p>
        </div>
        <button type="button" className="primary" onClick={() => setOpen(true)}>Nouvelle entrée</button>
      </div>
      {products.length === 0 && <p className="muted">Ajoutez d'abord un produit. <Link to="/produits/nouveau">Nouveau produit</Link></p>}
      <div className="grid-2">
        {recent.map((entry) => (
          <article key={entry.id} className="ticket" style={{ padding: 12, boxShadow: "none" }}>
            <div className="row-between">
              <strong>{entry.productName}</strong>
              <span>{formatQty(entry.quantity)} {entry.unitName}</span>
            </div>
            <p className="muted">{entry.supplierName} · {entry.businessDate} · {formatFcfa(entry.purchaseCost)} / {entry.unitName}</p>
            {entry.expiryDate && <p className="muted">Péremption {entry.expiryDate}</p>}
          </article>
        ))}
      </div>
      {recent.length === 0 && <p className="muted">Aucune entrée pour le moment.</p>}
      {open && <EntryForm products={products} suppliers={suppliers} onClose={() => setOpen(false)} sellerId={seller.id} sellerName={seller.name} />}
    </div>
  );
}

function EntryForm({
  products,
  suppliers,
  onClose,
  sellerId,
  sellerName,
}: {
  products: ReturnType<typeof useProducts> extends infer T ? Exclude<T, undefined> : never;
  suppliers: string[];
  onClose: () => void;
  sellerId: string;
  sellerName: string;
}) {
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const product = products.find((item) => item.id === productId);
  const [unitId, setUnitId] = useState(product?.units[0]?.id ?? "");
  const unit = product?.units.find((item) => item.id === unitId) ?? product?.units[0];
  const [supplier, setSupplier] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [cost, setCost] = useState("");
  const [businessDate, setBusinessDate] = useState(abidjanDateISO());
  const [expiry, setExpiry] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const preview = useMemo(() => {
    if (!product || !unit) return null;
    const qty = Number(quantity);
    const purchase = Number(cost);
    if (!(qty > 0) || !(purchase >= 0)) return null;
    const base = qty * unit.factor;
    const next = receiveStock(product.stockBase, product.avgCost, base, qty * purchase);
    return next;
  }, [product, unit, quantity, cost]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!product || !unit) return;
    const input: StockEntryInput = {
      id: createId(),
      createdAt: new Date().toISOString(),
      businessDate,
      productId: product.id,
      productName: product.name,
      supplierName: supplier.trim(),
      unitId: unit.id,
      unitName: unit.name,
      factor: unit.factor,
      quantity: Number(quantity),
      purchaseCost: Number(cost),
      expiryDate: expiry || null,
      sellerId,
      sellerName,
    };
    const message = validateStockEntry(input);
    if (message) {
      setError(message);
      return;
    }
    setBusy(true);
    try {
      await saveStockEntry(input);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Entrée impossible.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="entry-title" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void save(event)}>
        <h2 id="entry-title">Nouvelle entrée</h2>
        <label className="field">
          <span>Produit</span>
          <select aria-label="Produit" value={productId} onChange={(event) => {
            const next = products.find((item) => item.id === event.target.value);
            setProductId(event.target.value);
            setUnitId(next?.units[0]?.id ?? "");
          }}>
            {products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Unité</span>
          <select aria-label="Unité" value={unit?.id ?? ""} onChange={(event) => setUnitId(event.target.value)}>
            {product?.units.map((item) => <option key={item.id} value={item.id}>{item.name} (×{formatQty(item.factor)})</option>)}
          </select>
        </label>
        <label className="field">
          <span>Fournisseur</span>
          <input value={supplier} onChange={(event) => setSupplier(event.target.value)} list="fournisseurs" required placeholder="Ex. Marché de Marcory" />
          <datalist id="fournisseurs">{suppliers.map((name) => <option key={name} value={name} />)}</datalist>
        </label>
        <div className="form-grid two">
          <label className="field"><span>Quantité</span><input aria-label="Quantité" type="number" min="0" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></label>
          <label className="field"><span>Prix d'achat unitaire</span><input value={cost} onChange={(event) => setCost(event.target.value)} inputMode="numeric" required /></label>
          <label className="field"><span>Date d'entrée</span><input type="date" value={businessDate} onChange={(event) => setBusinessDate(event.target.value)} required /></label>
          <label className="field"><span>Péremption (facultatif)</span><input type="date" value={expiry} onChange={(event) => setExpiry(event.target.value)} /></label>
        </div>
        {preview && product && <p className="ok-note">Stock après entrée : {formatQty(preview.stockBase)} {product.baseUnitName}. Nouveau CUMP : {formatFcfa(preview.avgCost)} / {product.baseUnitName}.</p>}
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button className="primary green" type="submit" disabled={busy}>Enregistrer l'entrée</button>
          <button type="button" className="text-btn" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </div>
  );
}
