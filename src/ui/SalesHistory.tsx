import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { abidjanDateISO, addCalendarDays, formatDateFr } from "../domain/dates";
import { formatFcfa } from "../domain/money";
import type { Sale } from "../domain/types";
import { useAllSales } from "./hooks";
import { usePaging } from "./Pager";
import { useCan, useManagerRights } from "./permissions";
import { Receipt } from "./Receipt";
import { useSession } from "./session";
import { TicketCard } from "./TicketCard";
import { VoidSaleDialog } from "./VoidSale";

/** Every ticket of a day, cancelled ones included. The owner can cancel any sale here, not just the latest. */
export function SalesHistoryPage() {
  const { seller, settings } = useSession();
  const managerRights = useManagerRights();
  const voidRight = useCan("voidSale");
  const canVoid = managerRights && voidRight;
  const all = useAllSales() ?? [];
  const [date, setDate] = useState(abidjanDateISO());
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [voiding, setVoiding] = useState<Sale | null>(null);

  // A seller sees their own tickets only, as on the dashboard.
  const day = useMemo(
    () => all.filter((sale) => sale.createdAt.slice(0, 10) === date && (seller.role === "owner" || sale.sellerId === seller.id)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    [all, date, seller.role, seller.id],
  );
  const counted = day.filter((sale) => !sale.voided);
  const voided = day.length - counted.length;
  const { shown, pager } = usePaging(day, [10, 25, 50], 25, "Tickets par page", date);

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Historique des ventes</h2>
          <p className="lede">
            {counted.length} vente{counted.length > 1 ? "s" : ""} · {formatFcfa(counted.reduce((sum, sale) => sum + sale.total, 0))}
            {voided > 0 && ` · ${voided} annulée${voided > 1 ? "s" : ""} (non comptée${voided > 1 ? "s" : ""})`}
          </p>
        </div>
        <Link to="/">Retour</Link>
      </div>
      <div className="actions" style={{ marginBottom: 8, alignItems: "flex-end" }}>
        <label className="field" style={{ margin: 0 }}>
          <span>Journée</span>
          <input type="date" value={date} max={abidjanDateISO()} onChange={(event) => setDate(event.target.value || abidjanDateISO())} />
        </label>
        <button type="button" className="chip" onClick={() => setDate(addCalendarDays(abidjanDateISO(), -1))}>Hier</button>
        <button type="button" className="chip" onClick={() => setDate(abidjanDateISO())}>Aujourd'hui</button>
      </div>
      {day.length === 0 && <p className="muted">Aucune vente le {formatDateFr(date)}.</p>}
      <div className="grid-2">
        {shown.map((sale) => (
          <TicketCard key={sale.id} sale={sale} canVoid={canVoid} onReceipt={() => setReceipt(sale)} onVoid={() => setVoiding(sale)} />
        ))}
      </div>
      {pager}
      {receipt && <Receipt sale={receipt} settings={settings} onClose={() => setReceipt(null)} />}
      {voiding && <VoidSaleDialog sale={voiding} onClose={() => setVoiding(null)} />}
    </div>
  );
}
