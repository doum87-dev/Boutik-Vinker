import { useState } from "react";
import { formatDateTimeFr } from "../domain/dates";
import { createId } from "../domain/id";
import { formatFcfa } from "../domain/money";
import { paymentLabel, type Sale } from "../domain/types";
import { formatQtyUnit } from "../domain/units";
import { saveSaleVoid } from "../db/repository";
import { useSession } from "./session";

const QUICK_REASONS = ["Erreur de saisie", "Le client a renoncé", "Produit retourné", "Mauvais prix"];

/** Owner-only: cancels a whole ticket (or takes it back), with a reason, and puts the goods back in stock unless told otherwise. */
export function VoidSaleDialog({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const { seller } = useSession();
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await saveSaleVoid({ id: createId(), createdAt: new Date().toISOString(), saleId: sale.id, reason: reason.trim(), restock, sellerId: seller.id, sellerName: seller.name });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "L'annulation n'a pas été enregistrée.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="void-title" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void confirm(event)}>
        <h2 id="void-title">Annuler cette vente</h2>
        <p className="lede">
          {formatFcfa(sale.total)} · {paymentLabel(sale.paymentMethod)} · {sale.sellerName} · {formatDateTimeFr(sale.createdAt)}
        </p>
        <p className="muted" style={{ margin: "6px 0" }}>{sale.lines.map((line) => `${formatQtyUnit(line.quantity, line.unitName)} ${line.productName}`).join(", ")}</p>
        <p className="alert" style={{ margin: "8px 0" }}>
          Le ticket ne comptera plus dans le chiffre d'affaires, le bénéfice ni le pointage{sale.paymentMethod === "credit" ? ", et le crédit du client sera réduit" : ""}. Il reste visible dans l'historique. Cette action ne peut pas être défaite.
        </p>
        <label className="field">
          <span>Motif (obligatoire)</span>
          <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} autoFocus aria-label="Motif de l'annulation" placeholder="Ex. erreur de saisie" required />
        </label>
        <div className="chips chips-wrap" role="group" aria-label="Motifs courants" style={{ marginBottom: 8 }}>
          {QUICK_REASONS.map((item) => <button key={item} type="button" className="chip" onClick={() => setReason(item)}>{item}</button>)}
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
          <input type="checkbox" checked={restock} onChange={(event) => setRestock(event.target.checked)} />
          <span>Remettre les produits en stock</span>
        </label>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button className="danger-btn" type="submit" disabled={busy || reason.trim().length < 3}>{busy ? "Annulation…" : "Annuler la vente"}</button>
          <button type="button" className="text-btn" onClick={onClose}>Garder la vente</button>
        </div>
      </form>
    </div>
  );
}
