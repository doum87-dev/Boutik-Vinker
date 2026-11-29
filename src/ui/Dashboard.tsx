import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { summarize } from "../domain/dashboard";
import { formatDateFr, formatLongDate, greeting, type Period } from "../domain/dates";
import { stockStatus } from "../domain/inventory";
import { formatFcfa } from "../domain/money";
import { formatQtyUnit } from "../domain/units";
import { paymentLabel, type PaymentMethod } from "../domain/types";
import { useEntries, useLots, useProducts, useSales, useSellers } from "./hooks";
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
  const sales = useSales() ?? [];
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
        period,
        expiryAlertDays: settings?.expiryAlertDays ?? 7,
        sellerId: owner ? sellerFilter || null : seller.id,
      }),
    [sales, products, lots, sellers, period, settings?.expiryAlertDays, owner, sellerFilter, seller.id],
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
        <div className="tabs" role="tablist" aria-label="Période">
          {PERIODS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={period === item.id} onClick={() => setPeriod(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>
      {owner && missingCosts > 0 && (
        <p className="alert" role="status" style={{ marginBottom: 12 }}>
          {missingCosts} entrée{missingCosts > 1 ? "s" : ""} de stock sans prix d'achat : les bénéfices sont incomplets. <Link to="/stock?onglet=entrees">Compléter</Link>
        </p>
      )}
      {owner && sellers.filter((item) => item.active).length > 1 && (
        <label className="field">
          <span>Vendeur</span>
          <select value={sellerFilter} onChange={(event) => setSellerFilter(event.target.value)} aria-label="Filtrer par vendeur">
            <option value="">Toute l'équipe</option>
            {sellers.filter((item) => item.active).map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </label>
      )}
      <div className="stats">
        <section className="hero-stat" aria-label="Chiffre d'affaires">
          <p>Chiffre d'affaires</p>
          <strong>{formatFcfa(summary.revenue)}</strong>
          <span className="muted">{summary.saleCount} vente{summary.saleCount > 1 ? "s" : ""}</span>
        </section>
        {owner ? (
          <section className="hero-stat profit" aria-label="Bénéfice">
            <p>Bénéfice</p>
            <strong>{formatFcfa(summary.profit)}</strong>
            <span>{summary.revenue > 0 ? `${Math.round((summary.profit / summary.revenue) * 100)} % de marge` : "Aucune vente"}</span>
          </section>
        ) : (
          <section className="hero-stat">
            <p>Votre caisse</p>
            <strong>{formatFcfa(summary.payments.find((payment) => payment.method === "especes")?.total ?? 0)}</strong>
            <span className="muted">Espèces encaissées</span>
          </section>
        )}
      </div>
      <div className="grid-3">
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
      <section className="card" style={{ marginTop: 12 }} aria-label="Dernières ventes">
        <h3>Derniers tickets</h3>
        {recent.length === 0 && <p className="muted">Aucune vente enregistrée.</p>}
        <div className="grid-2" style={{ marginTop: 8 }}>
          {recent.map((sale) => (
            <article className="ticket" key={sale.id} style={{ padding: 12, boxShadow: "none" }}>
              <div className="row-between">
                <strong>{formatFcfa(sale.total)}</strong>
                <span className="badge">{paymentLabel(sale.paymentMethod)}</span>
              </div>
              <p className="muted">{sale.sellerName} · {sale.lines.map((line) => `${formatQtyUnit(line.quantity, line.unitName)} ${line.productName}`).join(", ")}</p>
              <button type="button" className="text-btn" onClick={() => setReceipt(sale)}>Reçu</button>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function payColor(method: PaymentMethod): string {
  if (method === "especes") return "#1e2939";
  if (method === "orange_money") return "#ff6900";
  if (method === "mtn_momo") return "#f0b100";
  if (method === "moov_money") return "#104e64";
  if (method === "wave") return "#00b8db";
  return "#6a7282";
}
