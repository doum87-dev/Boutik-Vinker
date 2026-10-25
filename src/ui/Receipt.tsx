import { formatFcfa } from "../domain/money";
import { formatQty } from "../domain/units";
import { paymentLabel, type PaymentMethod, type Settings } from "../domain/types";
import { Mark } from "./icons";

export interface ReceiptData {
  id: string;
  createdAt: string;
  sellerName: string;
  paymentMethod: PaymentMethod;
  customerName: string | null;
  lines: Array<{ productName: string; unitName: string; quantity: number; unitPrice: number }>;
}

const ticketDate = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Abidjan", dateStyle: "short", timeStyle: "short" });

/** Narrow 80 mm customer receipt, printed or saved as PDF from the browser. */
export function Receipt({ sale, settings, onClose }: { sale: ReceiptData; settings: Settings | null; onClose: () => void }) {
  const lines = sale.lines.map((line) => ({ ...line, total: Math.round(line.quantity * line.unitPrice) }));
  const total = lines.reduce((sum, line) => sum + line.total, 0);
  return (
    <div className="modal-back receipt-back">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Reçu">
        <div className="receipt-print">
          <div className="receipt-head">
            <Mark logo={settings?.logo} />
            <strong>{settings?.storeName ?? "Boutik-Vinker"}</strong>
            <span>{ticketDate.format(new Date(sale.createdAt))}</span>
            <span>Ticket {sale.id.slice(0, 8).toUpperCase()} · {sale.sellerName}</span>
          </div>
          <div className="receipt-lines">
            {lines.map((line, index) => (
              <div key={index} className="receipt-line">
                <span>{line.productName}</span>
                <small>{formatQty(line.quantity)} {line.unitName} × {formatFcfa(line.unitPrice)}</small>
                <b>{formatFcfa(line.total)}</b>
              </div>
            ))}
          </div>
          <div className="receipt-total">
            <span>TOTAL</span>
            <b>{formatFcfa(total)}</b>
          </div>
          <p className="receipt-foot">
            {paymentLabel(sale.paymentMethod)}
            {sale.customerName && <> · {sale.customerName}</>}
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
