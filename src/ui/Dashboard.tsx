import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { summarize } from "../domain/dashboard";
import { formatDateFr, formatLongDate, greeting, previousLabel, type Period } from "../domain/dates";
import type { TimeBucket } from "../domain/dashboard";
import { stockStatus } from "../domain/inventory";
import { formatFcfa } from "../domain/money";
import { formatQtyUnit } from "../domain/units";
import { paymentLabel, type PaymentMethod, type Sale } from "../domain/types";
import { useAllSales, useEntries, useLedger, useLots, useProducts, useSellers } from "./hooks";
import { useCan, useManagerRights } from "./permissions";
import { TicketCard } from "./TicketCard";
import { VoidSaleDialog } from "./VoidSale";
import { Receipt, type ReceiptData } from "./Receipt";
import { useSession } from "./session";

const PERIODS: { id: Period; label: string }[] = [
  { id: "today", label: "Aujourd'hui" },
  { id: "week", label: "Semaine" },
  { id: "month", label: "Mois" },
];

export function DashboardPage() {
  const { seller, settings } = useSession();
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const owner = seller.role === "owner";
  const products = useProducts() ?? [];
  const missingCosts = (useEntries() ?? []).filter((entry) => entry.costMissing).length;
  // Every sale, cancelled ones included: summarize leaves them out of the figures and counts them apart.
  const sales = useAllSales() ?? [];
  const managerRights = useManagerRights();
  const voidRight = useCan("voidSale");
  const canVoid = managerRights && voidRight;
  const canExpenses = useCan("expenses");
  const [voiding, setVoiding] = useState<Sale | null>(null);
  const ledger = useLedger();
  const lots = useLots() ?? [];
  const sellers = useSellers() ?? [];
  const [period, setPeriod] = useState<Period>("today");
  const [sellerFilter, setSellerFilter] = useState<string>("");

  const summary = useMemo(
    () =>
      summarize({
        sales,
        products,
        lots,
        sellers,
        ledger: owner && canExpenses ? ledger : undefined,
        period,
        expiryAlertDays: settings?.expiryAlertDays ?? 7,
        sellerId: owner ? sellerFilter || null : seller.id,
      }),
    [sales, products, lots, sellers, ledger, canExpenses, period, settings?.expiryAlertDays, owner, sellerFilter, seller.id],
  );
  const recent = sales
    .filter((sale) => (owner && !sellerFilter ? true : sale.sellerId === (sellerFilter || seller.id)))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 6);
  const maxPay = Math.max(1, ...summary.payments.map((payment) => payment.total));

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">{formatLongDate()}</p>
          <h2>{greeting()}, {seller.name.split(" ")[0]}</h2>
        </div>
        <div className="head-tools">
          {owner && sellers.filter((item) => item.active).length > 1 && (
            <select value={sellerFilter} onChange={(event) => setSellerFilter(event.target.value)} aria-label="Filtrer par vendeur">
              <option value="">Toute l'équipe</option>
              {sellers.filter((item) => item.active).map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          )}
          <div className="tabs" role="tablist" aria-label="Période">
            {PERIODS.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={period === item.id} onClick={() => setPeriod(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {owner && missingCosts > 0 && (
        <p className="alert" role="status" style={{ marginBottom: 12 }}>
          {missingCosts} entrée{missingCosts > 1 ? "s" : ""} de stock sans prix d'achat : les bénéfices sont incomplets. <Link to="/stock?onglet=entrees">Compléter</Link>
        </p>
      )}
      <div className="stats dash">
        <section className="hero-stat" aria-label="Chiffre d'affaires">
          <p>Chiffre d'affaires</p>
          <strong>{formatFcfa(summary.revenue)}</strong>
          <Delta now={summary.revenue} before={summary.previous.revenue} period={period} />
        </section>
        {owner ? (
          <section className="hero-stat profit" aria-label="Bénéfice">
            <p>Bénéfice</p>
            <strong>{formatFcfa(summary.profit)}</strong>
            {summary.revenue > 0 && <span>{Math.round((summary.profit / summary.revenue) * 100)} % de marge</span>}
            <Delta now={summary.profit} before={summary.previous.profit} period={period} />
          </section>
        ) : (
          <section className="hero-stat">
            <p>Votre caisse</p>
            <strong>{formatFcfa(summary.payments.find((payment) => payment.method === "especes")?.total ?? 0)}</strong>
            <span className="muted">Espèces encaissées</span>
          </section>
        )}
        <div className="kpi"><span>Tickets</span><strong>{summary.saleCount}</strong><small>{summary.previous.saleCount} {previousLabel(period)}</small></div>
        <div className="kpi"><span>Panier moyen</span><strong>{formatFcfa(summary.averageBasket)}</strong><small>par ticket</small></div>
      </div>
      {owner && canExpenses && !sellerFilter && (
        <div className="kpi-row" aria-label="Dépenses et bénéfice net" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
          <Link to="/depenses" className="kpi"><span>Dépenses</span><strong>{formatFcfa(summary.expenses.total)}</strong><small>{summary.expenses.byCategory[0]?.category ?? "Enregistrer une dépense"}</small></Link>
          <section className="kpi" aria-label="Bénéfice net"><span>Bénéfice net</span><strong>{formatFcfa(summary.netProfit)}</strong><Delta now={summary.netProfit} before={summary.previousNetProfit} period={period} /></section>
        </div>
      )}
      {owner && (summary.discountTotal > 0 || summary.voidedCount > 0) && (
        <div className="kpi-row" aria-label="Remises et annulations">
          {summary.discountTotal > 0 && <Link to="/ventes" className="kpi warn"><span>Remises accordées</span><strong>{formatFcfa(summary.discountTotal)}</strong><small>voir l'historique</small></Link>}
          {summary.voidedCount > 0 && <Link to="/ventes" className="kpi danger"><span>Ventes annulées</span><strong>{summary.voidedCount}</strong><small>{formatFcfa(summary.voidedTotal)} non comptés</small></Link>}
        </div>
      )}
      <section className="card" aria-label="Ventes dans le temps">
        <div className="row-between">
          <h3>{period === "today" ? "Ventes par heure" : "Ventes par jour"}</h3>
          <span className="muted">{summary.buckets.some((item) => item.total > 0) ? `Pic : ${peak(summary.buckets)}` : ""}</span>
        </div>
        <TimeChart buckets={summary.buckets} />
      </section>
      <div className="grid-3" style={{ marginTop: 10 }}>
        <section className="card" aria-label="Encaissements">
          <h3>Encaissements</h3>
          {summary.payments.length === 0 && <p className="muted">Aucune vente sur cette période.</p>}
          {summary.payments.map((payment) => (
            <div key={payment.method}>
              <div className="bar-row">
                <span>{paymentLabel(payment.method)}</span>
                <strong>{formatFcfa(payment.total)}</strong>
                <div className="bar" aria-hidden="true"><span style={{ width: `${(payment.total / maxPay) * 100}%`, background: payColor(payment.method) }} /></div>
              </div>
            </div>
          ))}
        </section>
        <section className="card" aria-label="Meilleures ventes">
          <h3>Meilleures ventes</h3>
          {summary.bestSellers.length === 0 && <p className="muted">Les ventes apparaîtront ici.</p>}
          {summary.bestSellers.map((item) => (
            <div className="line" key={item.productId}>
              <span>{item.name}<br /><small className="muted">{formatQtyUnit(item.baseQuantity, products.find((product) => product.id === item.productId)?.baseUnitName ?? "unité")}</small></span>
              <strong>{formatFcfa(item.revenue)}</strong>
            </div>
          ))}
        </section>
        <section className="card" aria-label="Alertes">
          <h3>À surveiller</h3>
          {summary.lowStock.length === 0 && summary.expiring.length === 0 && <p className="muted">Rien d'urgent. Le stock tient.</p>}
          {summary.lowStock.slice(0, 5).map((product) => (
            <div className="alert-row" key={product.id}>
              <span>{product.name}<br /><small className="muted">{formatQtyUnit(product.stockBase, product.baseUnitName)}</small></span>
              {stockStatus(product) === "out" ? <span className="badge danger">Rupture</span> : <span className="badge warn">Stock bas</span>}
            </div>
          ))}
          {summary.expiring.slice(0, 5).map((item) => (
            <div className="alert-row" key={item.lot.id}>
              <span>{item.lot.productName}<br /><small className="muted">{item.lot.supplierName} · {item.lot.expiryDate ? formatDateFr(item.lot.expiryDate) : ""} · {item.days < 0 ? "Périmé" : item.days === 0 ? "Aujourd'hui" : `${item.days} j`}</small></span>
              <span className={item.days < 0 ? "badge danger" : "badge warn"}>{item.days < 0 ? "Périmé" : "Péremption"}</span>
            </div>
          ))}
          {owner && <Link to="/stock">Réapprovisionner</Link>}
        </section>
      </div>
      {owner && (
        <section className="card" style={{ marginTop: 12 }} aria-label="Ventes par vendeur">
          <h3>Ventes par vendeur</h3>
          {summary.sellers.length === 0 && <p className="muted">Personne n'a encore encaissé.</p>}
          {summary.sellers.map((item) => (
            <div className="seller-row" key={item.sellerId}>
              <span>{item.sellerName}<br /><small className="muted">{item.count} vente{item.count > 1 ? "s" : ""}</small></span>
              <strong>{formatFcfa(item.total)}</strong>
            </div>
          ))}
        </section>
      )}
      {receipt && <Receipt sale={receipt} settings={settings} onClose={() => setReceipt(null)} />}
      {voiding && <VoidSaleDialog sale={voiding} onClose={() => setVoiding(null)} />}
      <section className="card" style={{ marginTop: 12 }} aria-label="Dernières ventes">
        <div className="row-between">
          <h3>Derniers tickets</h3>
          <Link to="/ventes">Tout voir</Link>
        </div>
        {recent.length === 0 && <p className="muted">Aucune vente enregistrée.</p>}
        <div className="ticket-list">
          {recent.map((sale) => (
            <TicketCard compact key={sale.id} sale={sale} canVoid={canVoid} onReceipt={() => setReceipt(sale)} onVoid={() => setVoiding(sale)} />
          ))}
        </div>
      </section>
    </div>
  );
}

function payColor(method: PaymentMethod): string {
  if (method === "especes") return "var(--pay-cash)";
  if (method === "orange_money") return "#ff6900";
  if (method === "mtn_momo") return "#f0b100";
  if (method === "moov_money") return "#104e64";
  if (method === "wave") return "#00b8db";
  return "#6a7282";
}

/** "▲ +12 % hier": how this figure moved against the same stretch of the previous period. */
function Delta({ now, before, period }: { now: number; before: number; period: Period }) {
  if (now === 0 && before === 0) return <span className="muted">Aucune vente</span>;
  if (before === 0) return <span className="delta up">Rien {previousLabel(period)}</span>;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  if (pct === 0) return <span className="delta">= {previousLabel(period)}</span>;
  return <span className={pct > 0 ? "delta up" : "delta down"}>{pct > 0 ? "▲ +" : "▼ −"}{Math.abs(pct)} % vs {previousLabel(period)}</span>;
}

function peak(buckets: TimeBucket[]): string {
  const best = buckets.reduce((top, item) => (item.total > top.total ? item : top), buckets[0]);
  return `${best.label} · ${formatFcfa(best.total)}`;
}

/** A label every `step` bars; the current bar gets its own only if it does not sit next to another label. */
function showLabel(index: number, step: number, current: boolean): boolean {
  if (index % step === 0) return true;
  if (!current) return false;
  const gap = Math.min(index % step, step - (index % step));
  return gap >= 2;
}

function TimeChart({ buckets }: { buckets: TimeBucket[] }) {
  const max = Math.max(1, ...buckets.map((item) => item.total));
  // Show about eight labels so they never collide, whatever the number of bars.
  const step = Math.max(1, Math.ceil(buckets.length / 8));
  return (
    <div className="chart" role="img" aria-label={`Ventes : ${buckets.map((item) => `${item.label} ${formatFcfa(item.total)}`).join(", ")}`}>
      {buckets.map((item, index) => (
        <div className="chart-col" key={item.key} title={`${item.label} : ${formatFcfa(item.total)} · ${item.count} vente${item.count > 1 ? "s" : ""}`}>
          <div className="chart-bar-wrap">
            <div className={item.current ? "chart-bar now" : item.total > 0 ? "chart-bar" : "chart-bar empty"} style={{ height: `${item.total > 0 ? Math.max(4, (item.total / max) * 100) : 2}%` }} />
          </div>
          <span className="chart-label">{showLabel(index, step, item.current) ? item.label : ""}</span>
        </div>
      ))}
    </div>
  );
}
