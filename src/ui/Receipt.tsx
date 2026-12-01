import { formatFcfa } from "../domain/money";
import { formatDateTimeFr } from "../domain/dates";
import { formatQtyUnit } from "../domain/units";
import { paymentLabel, type PaymentMethod, type Settings } from "../domain/types";
import { Mark } from "./icons";

export interface ReceiptData {
  id: string;
  createdAt: string;
  sellerName: string;
  paymentMethod: PaymentMethod;
  paymentRef?: string;
  customerName: string | null;
  lines: Array<{ productName: string; unitName: string; quantity: number; unitPrice: number }>;
  discount?: number;
  discountReason?: string;
  /** Present when the sale was cancelled: the receipt says so instead of looking valid. */
  voided?: { reason: string };
}


/** Narrow 80 mm customer receipt, printed or saved as PDF from the browser. */
export function Receipt({ sale, settings, onClose }: { sale: ReceiptData; settings: Settings | null; onClose: () => void }) {
  const lines = sale.lines.map((line) => ({ ...line, total: Math.round(line.quantity * line.unitPrice) }));
  const subtotal = lines.reduce((sum, line) => sum + line.total, 0);
  const discount = sale.discount && sale.discount > 0 && sale.discount < subtotal ? sale.discount : 0;
  const total = subtotal - discount;
  return (
    <div className="modal-back receipt-back">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Reçu">
        <div className="receipt-print">
          <div className="receipt-head">
            <Mark logo={settings?.logo} />
            <strong>{settings?.storeName ?? "Boutik-Vinker"}</strong>
            <span>{formatDateTimeFr(sale.createdAt)}</span>
            <span>Ticket {sale.id.slice(0, 8).toUpperCase()} · {sale.sellerName}</span>
          </div>
          <div className="receipt-lines">
            {lines.map((line, index) => (
              <div key={index} className="receipt-line">
                <span>{line.productName}</span>
                <small>{formatQtyUnit(line.quantity, line.unitName)} × {formatFcfa(line.unitPrice)}</small>
                <b>{formatFcfa(line.total)}</b>
              </div>
            ))}
          </div>
          {discount > 0 && (
            <div className="receipt-line" style={{ paddingTop: 6 }}>
              <span>Sous-total</span>
              <b>{formatFcfa(subtotal)}</b>
              <span>Remise{sale.discountReason ? ` (${sale.discountReason})` : ""}</span>
              <b>−{formatFcfa(discount)}</b>
            </div>
          )}
          <div className="receipt-total">
            <span>TOTAL</span>
            <b>{formatFcfa(total)}</b>
          </div>
          {sale.voided && <p className="receipt-foot"><b>VENTE ANNULÉE</b><br />{sale.voided.reason}</p>}
          <p className="receipt-foot">
            {paymentLabel(sale.paymentMethod)}
            {sale.customerName && <> · {sale.customerName}</>}
            {sale.paymentRef && <> · Réf. {sale.paymentRef}</>}
            <br />Merci de votre visite !
          </p>
        </div>
        <div className="actions receipt-actions">
          <button type="button" className="primary green" onClick={() => window.print()}>Imprimer</button>
          <button type="button" className="ghost" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>
  );
}
