import { formatDateTimeFr } from "../domain/dates";
import { formatFcfa } from "../domain/money";
import { paymentLabel, type Sale } from "../domain/types";
import { formatQtyUnit } from "../domain/units";

/** One sale as a ticket: a cancelled one is struck through and says who cancelled it, when and why. */
export function TicketCard({ sale, canVoid, onReceipt, onVoid, compact }: { sale: Sale; canVoid: boolean; onReceipt: () => void; onVoid: () => void; compact?: boolean }) {
  if (compact) return <TicketRow sale={sale} canVoid={canVoid} onReceipt={onReceipt} onVoid={onVoid} />;
  return (
    <article className={sale.voided ? "ticket is-void" : "ticket"} style={{ padding: 12, boxShadow: "none" }}>
      <div className="row-between">
        <strong className={sale.voided ? "void-amount" : undefined}>{formatFcfa(sale.total)}</strong>
        <span>
          {sale.voided && <span className="badge danger" style={{ marginRight: 6 }}>Annulée</span>}
          <span className="badge">{paymentLabel(sale.paymentMethod)}</span>
        </span>
      </div>
      <p className="muted">
        {formatDateTimeFr(sale.createdAt)} · {sale.sellerName} · {sale.lines.map((line) => `${formatQtyUnit(line.quantity, line.unitName)} ${line.productName}`).join(", ")}
      </p>
      {sale.discount ? (
        <p className="muted">Remise de {formatFcfa(sale.discount)} sur {formatFcfa(sale.grossTotal)} · {sale.discountReason}{sale.discountByName ? ` · ${sale.discountByName}` : ""}</p>
      ) : null}
      {sale.voided && (
        <p className="void-note">
          Annulée par {sale.voided.byName} le {formatDateTimeFr(sale.voided.at)} · {sale.voided.reason} · {sale.voided.restock ? "produits remis en stock" : "produits non remis en stock"}
        </p>
      )}
      <div className="actions">
        <button type="button" className="text-btn" onClick={onReceipt}>Reçu</button>
        {canVoid && !sale.voided && <button type="button" className="text-btn" style={{ color: "var(--danger)" }} onClick={onVoid}>Annuler la vente</button>}
      </div>
    </article>
  );
}

/** One line per ticket for the home page: hour, who and what, how it was paid, amount, then the actions. */
function TicketRow({ sale, canVoid, onReceipt, onVoid }: { sale: Sale; canVoid: boolean; onReceipt: () => void; onVoid: () => void }) {
  const items = sale.lines.map((line) => `${formatQtyUnit(line.quantity, line.unitName)} ${line.productName}`).join(", ");
  return (
    <article className={sale.voided ? "ticket-row is-void" : "ticket-row"}>
      <time className="ticket-time" dateTime={sale.createdAt}>
        {formatDateTimeFr(sale.createdAt).slice(-5)}
        <small>{formatDateTimeFr(sale.createdAt).slice(0, 5)}</small>
      </time>
      <div className="ticket-main">
        <span className="ticket-items" title={items}>{items}</span>
        <small className="muted">
          {sale.sellerName}
          {sale.discount ? ` · remise ${formatFcfa(sale.discount)}` : ""}
          {sale.voided ? ` · annulée par ${sale.voided.byName} (${sale.voided.reason})` : ""}
        </small>
      </div>
      <span className="ticket-badges">
        {sale.voided && <span className="badge danger">Annulée</span>}
        <span className="badge">{paymentLabel(sale.paymentMethod)}</span>
      </span>
      <strong className={sale.voided ? "void-amount ticket-amount" : "ticket-amount"}>{formatFcfa(sale.total)}</strong>
      <span className="ticket-actions">
        <button type="button" className="text-btn" onClick={onReceipt}>Reçu</button>
        {canVoid && !sale.voided && <button type="button" className="text-btn" style={{ color: "var(--danger)" }} onClick={onVoid}>Annuler</button>}
      </span>
    </article>
  );
}
