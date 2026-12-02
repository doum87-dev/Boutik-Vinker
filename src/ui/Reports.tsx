import { useLiveQuery } from "dexie-react-hooks";
import { can } from "../domain/permissions";
import { FORBIDDEN_TEXT } from "./permissions";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { db } from "../db/db";
import { AUDIT_KINDS, buildAudit, type AuditKind } from "../domain/audit";
import { abidjanDateISO, addCalendarDays, formatDateFr, formatDateTimeFr, periodRange } from "../domain/dates";
import { toCsv, toXlsx, type Cell } from "../domain/export";
import { formatFcfa } from "../domain/money";
import { EXPIRY_BUCKETS, expiryBuckets, idleProducts, marginByProduct, restockSuggestions } from "../domain/reports";
import { formatQty, formatQtyUnit } from "../domain/units";
import { downloadFile, printReport, slug } from "./download";
import { useAdjustments, useAllSales, useEntries, useLots, useProducts, useSales } from "./hooks";
import { useSession } from "./session";

type Tab = "expiry" | "margins" | "idle" | "restock" | "audit";

const TABS: { id: Tab; label: string; param: string }[] = [
  { id: "expiry", label: "À écouler", param: "peremption" },
  { id: "margins", label: "Marges", param: "marges" },
  { id: "idle", label: "Sans vente", param: "sans-vente" },
  { id: "restock", label: "Réappro", param: "reappro" },
  { id: "audit", label: "Audit", param: "audit" },
];

export function ReportsPage() {
  const { seller, settings } = useSession();
  const [params, setParams] = useSearchParams();
  if (seller.role !== "owner") return <p>Les rapports sont réservés au gérant.</p>;
  if (!can(seller, "reports")) return <p>{FORBIDDEN_TEXT}</p>;
  const tab = TABS.find((item) => item.param === params.get("rapport"))?.id ?? "expiry";
  const current = TABS.find((item) => item.id === tab)!;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Rapports</h2>
        </div>
        <Link to="/plus">Retour</Link>
      </div>
      <div className="tabs" role="tablist" aria-label="Rapports" style={{ marginBottom: 12, width: "fit-content", maxWidth: "100%", overflowX: "auto" }}>
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setParams(item.id === "expiry" ? {} : { rapport: item.param })}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="report-sheet">
        <div className="print-only report-head">
          <strong>{settings?.storeName ?? "Boutik-Vinker"}</strong> · {current.label} · {formatDateFr(abidjanDateISO())}
        </div>
        {tab === "expiry" && <ExpiryReport />}
        {tab === "margins" && <MarginsReport />}
        {tab === "idle" && <IdleReport />}
        {tab === "restock" && <RestockReport />}
        {tab === "audit" && <AuditReport />}
      </div>
    </div>
  );
}

function ExportBar({ name, rows, disabled }: { name: string; rows: Cell[][]; disabled?: boolean }) {
  const file = `${slug(name)}-${abidjanDateISO()}`;
  return (
    <div className="actions no-print" style={{ margin: "8px 0" }} aria-label="Exporter">
      <button type="button" className="ghost" disabled={disabled} onClick={() => downloadFile(`${file}.csv`, toCsv(rows), "text/csv;charset=utf-8")}>CSV</button>
      <button type="button" className="ghost" disabled={disabled} onClick={() => downloadFile(`${file}.xlsx`, new Uint8Array(toXlsx(name, rows)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}>Excel</button>
      <button type="button" className="ghost" disabled={disabled} onClick={printReport}>PDF</button>
    </div>
  );
}

function Chips<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="chips chips-wrap no-print" role="group" aria-label={label} style={{ marginBottom: 6 }}>
      {options.map((option) => (
        <button key={String(option.id)} type="button" className={option.id === value ? "chip on" : "chip"} onClick={() => onChange(option.id)}>{option.label}</button>
      ))}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="muted">{children}</p>;
}

/* ---------- À écouler ---------- */

function ExpiryReport() {
  const lots = useLots() ?? [];
  const products = useProducts() ?? [];
  const buckets = useMemo(() => expiryBuckets(lots, products), [lots, products]);
  const all = EXPIRY_BUCKETS.flatMap((bucket) => buckets[bucket.id].map((row) => ({ bucket: bucket.label, row })));
  const total = all.reduce((sum, item) => sum + item.row.value, 0);
  const rows: Cell[][] = [
    ["Tranche", "Produit", "Fournisseur", "Péremption", "Jours restants", "Reste (unité de base)", "Valeur (F CFA)"],
    ...all.map(({ bucket, row }) => [bucket, row.lot.productName, row.lot.supplierName, formatDateFr(row.lot.expiryDate ?? ""), row.days, row.lot.remainingBase, row.value]),
  ];

  return (
    <div>
      <p className="muted">Lots à vendre en priorité : péremption dans les 90 jours, ou déjà passée.</p>
      <ExportBar name="À écouler" rows={rows} disabled={all.length === 0} />
      {all.length === 0 && <Empty>Aucun lot ne périme dans les 90 jours.</Empty>}
      {EXPIRY_BUCKETS.map((bucket) => {
        const list = buckets[bucket.id];
        if (!list.length) return null;
        return (
          <section key={bucket.id} className="card" style={{ marginBottom: 10 }} aria-label={bucket.label}>
            <h3>{bucket.label} · {list.length} lot{list.length > 1 ? "s" : ""} · {formatFcfa(list.reduce((sum, row) => sum + row.value, 0))}</h3>
            {list.map((row) => {
              const product = products.find((item) => item.id === row.lot.productId);
              return (
                <div key={row.lot.id} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
                  <div>
                    <strong>{row.lot.productName}</strong>
                    <div className="muted">{row.lot.supplierName} · périme le {formatDateFr(row.lot.expiryDate ?? "")} ({row.days < 0 ? `il y a ${-row.days} j` : row.days === 0 ? "aujourd'hui" : `dans ${row.days} j`})</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <strong>{formatQtyUnit(row.lot.remainingBase, product?.baseUnitName ?? "")}</strong>
                    <div className="muted">{formatFcfa(row.value)}</div>
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
      {all.length > 0 && <p className="muted">Valeur totale concernée : {formatFcfa(total)}</p>}
    </div>
  );
}

/* ---------- Marges ---------- */

type MarginPeriod = "today" | "week" | "month" | "d90" | "all";

function MarginsReport() {
  const sales = useSales() ?? [];
  const products = useProducts() ?? [];
  const [period, setPeriod] = useState<MarginPeriod>("month");
  const range = useMemo(() => {
    if (period === "all") return undefined;
    if (period === "d90") return { from: `${addCalendarDays(abidjanDateISO(), -90)}T00:00:00.000Z`, to: "9999" };
    return periodRange(period);
  }, [period]);
  const list = useMemo(() => marginByProduct(sales, range), [sales, range]);
  const unit = (id: string) => products.find((product) => product.id === id)?.baseUnitName ?? "";
  const totals = list.reduce((sum, row) => ({ revenue: sum.revenue + row.revenue, cost: sum.cost + row.cost, profit: sum.profit + row.profit }), { revenue: 0, cost: 0, profit: 0 });
  const rows: Cell[][] = [
    ["Produit", "Quantité vendue (unité de base)", "Chiffre d'affaires (F CFA)", "Coût (F CFA)", "Marge (F CFA)", "Marge (%)"],
    ...list.map((row) => [row.name, row.baseQuantity, row.revenue, row.cost, row.profit, row.marginPct]),
    ["Total", null, totals.revenue, totals.cost, totals.profit, totals.revenue > 0 ? Math.round((totals.profit / totals.revenue) * 1000) / 10 : null],
  ];

  return (
    <div>
      <Chips<MarginPeriod>
        label="Période"
        value={period}
        onChange={setPeriod}
        options={[{ id: "today", label: "Aujourd'hui" }, { id: "week", label: "Semaine" }, { id: "month", label: "Mois" }, { id: "d90", label: "90 jours" }, { id: "all", label: "Tout" }]}
      />
      <ExportBar name="Marges par produit" rows={rows} disabled={list.length === 0} />
      {list.length === 0 && <Empty>Aucune vente sur cette période.</Empty>}
      {list.length > 0 && (
        <p>
          <strong>{formatFcfa(totals.profit)}</strong> de marge sur <strong>{formatFcfa(totals.revenue)}</strong> de ventes
          {totals.revenue > 0 && <> ({formatQty(Math.round((totals.profit / totals.revenue) * 1000) / 10)} %)</>}.
        </p>
      )}
      {list.map((row) => (
        <div key={row.productId} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <strong>{row.name}</strong>
            <div className="muted">Vendu : {formatQtyUnit(row.baseQuantity, unit(row.productId))} · CA {formatFcfa(row.revenue)} · coût {formatFcfa(row.cost)}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <strong style={{ color: row.profit < 0 ? "var(--danger)" : undefined }}>{formatFcfa(row.profit)}</strong>
            <div className="muted">{row.marginPct === null ? "—" : `${formatQty(row.marginPct)} %`}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Sans vente ---------- */

function IdleReport() {
  const products = useProducts() ?? [];
  const sales = useSales() ?? [];
  const [days, setDays] = useState(30);
  const list = useMemo(() => idleProducts(products, sales, days), [products, sales, days]);
  const tied = list.reduce((sum, row) => sum + row.stockValue, 0);
  const rows: Cell[][] = [
    ["Produit", "Catégorie", "Stock", "Dernière vente", "Jours sans vente", "Valeur immobilisée (F CFA)"],
    ...list.map((row) => [row.product.name, row.product.category, row.product.stockBase, row.lastSaleAt ? formatDateFr(row.lastSaleAt.slice(0, 10)) : "Jamais vendu", row.daysSince, row.stockValue]),
  ];

  return (
    <div>
      <Chips<number> label="Durée sans vente" value={days} onChange={setDays} options={[7, 15, 30, 60, 90].map((id) => ({ id, label: `${id} jours` }))} />
      <ExportBar name={`Sans vente depuis ${days} jours`} rows={rows} disabled={list.length === 0} />
      {list.length === 0 && <Empty>Tous les produits en stock se sont vendus ces {days} derniers jours.</Empty>}
      {list.length > 0 && <p><strong>{list.length}</strong> produit{list.length > 1 ? "s" : ""} en stock sans vente depuis {days} jours · <strong>{formatFcfa(tied)}</strong> immobilisés.</p>}
      {list.map((row) => (
        <div key={row.product.id} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <strong>{row.product.name}</strong>
            <div className="muted">{row.product.category} · {formatQtyUnit(row.product.stockBase, row.product.baseUnitName)} · {row.lastSaleAt ? `dernière vente le ${formatDateFr(row.lastSaleAt.slice(0, 10))} (il y a ${row.daysSince} j)` : "jamais vendu"}</div>
          </div>
          <strong>{row.stockValue > 0 ? formatFcfa(row.stockValue) : "—"}</strong>
        </div>
      ))}
    </div>
  );
}

/* ---------- Réapprovisionnement ---------- */

function RestockReport() {
  const products = useProducts() ?? [];
  const sales = useSales() ?? [];
  const [cover, setCover] = useState(14);
  const list = useMemo(() => restockSuggestions(products, sales, new Date(), 30, cover), [products, sales, cover]);
  const total = list.reduce((sum, row) => sum + row.estimatedCost, 0);
  const rows: Cell[][] = [
    ["Produit", "Stock", "Ventes par jour", "Jours de stock", "À commander (unité de base)", "À commander (conditionnement)", "Coût estimé (F CFA)"],
    ...list.map((row) => [row.product.name, row.stock, row.avgDaily, row.daysLeft, row.toOrder, formatQtyUnit(row.orderUnit.quantity, row.orderUnit.name), row.estimatedCost]),
  ];

  return (
    <div>
      <p className="muted">Quantités pour tenir le nombre de jours choisi, au rythme des ventes des 30 derniers jours.</p>
      <Chips<number> label="Jours à couvrir" value={cover} onChange={setCover} options={[7, 14, 30].map((id) => ({ id, label: `${id} jours` }))} />
      <ExportBar name={`Réapprovisionnement ${cover} jours`} rows={rows} disabled={list.length === 0} />
      {list.length === 0 && <Empty>Rien à commander : le stock couvre {cover} jours de ventes.</Empty>}
      {list.length > 0 && <p><strong>{list.length}</strong> produit{list.length > 1 ? "s" : ""} à commander · coût estimé <strong>{formatFcfa(total)}</strong>{list.some((row) => row.product.avgCost === 0) && " (hors produits sans coût connu)"}.</p>}
      {list.map((row) => (
        <div key={row.product.id} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <strong>{row.product.name}</strong>
            <div className="muted">
              {formatQtyUnit(row.stock, row.product.baseUnitName)} en stock · {formatQty(row.avgDaily)} par jour · il tient {formatQty(row.daysLeft)} jour{row.daysLeft >= 2 ? "s" : ""}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <strong>{formatQtyUnit(row.orderUnit.quantity, row.orderUnit.name)}</strong>
            <div className="muted">{row.orderUnit.name !== row.product.baseUnitName ? `${formatQtyUnit(row.toOrder, row.product.baseUnitName)} · ` : ""}{row.estimatedCost > 0 ? formatFcfa(row.estimatedCost) : "coût inconnu"}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Audit ---------- */

function AuditReport() {
  const entries = useEntries() ?? [];
  const adjustments = useAdjustments() ?? [];
  const ops = useLiveQuery(() => db.operations.filter((operation) => operation.type === "product.upsert" || operation.type === "stock.cost").toArray(), []) ?? [];
  const closings = useLiveQuery(() => db.dayClosings.toArray(), []) ?? [];
  const [kind, setKind] = useState<AuditKind | "all">("all");
  const [who, setWho] = useState("");
  const [shown, setShown] = useState(80);

  const allSales = useAllSales() ?? [];
  const all = useMemo(() => buildAudit({ ops, entries, adjustments, closings, sales: allSales }), [ops, entries, adjustments, closings, allSales]);
  const people = useMemo(() => [...new Set(all.map((row) => row.sellerName).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")), [all]);
  const list = all.filter((row) => (kind === "all" || row.kind === kind) && (!who || row.sellerName === who));
  const label = (id: AuditKind) => AUDIT_KINDS.find((item) => item.id === id)?.label ?? id;
  const rows: Cell[][] = [
    ["Date", "Type", "Produit", "Vendeur", "Détail"],
    ...list.map((row) => [formatDateTimeFr(row.at), label(row.kind), row.productName, row.sellerName || "Inconnu", row.summary]),
  ];

  return (
    <div>
      <p className="muted">Qui a changé un prix, entré du stock, retiré des unités ou pointé la journée. Les modifications faites avant l'ajout de ce journal n'ont pas d'auteur.</p>
      <Chips<AuditKind | "all"> label="Type" value={kind} onChange={(value) => { setKind(value); setShown(80); }} options={[{ id: "all", label: "Tout" }, ...AUDIT_KINDS]} />
      <label className="field no-print">
        <span>Vendeur</span>
        <select aria-label="Vendeur" value={who} onChange={(event) => { setWho(event.target.value); setShown(80); }}>
          <option value="">Tous</option>
          {people.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <ExportBar name="Journal d'audit" rows={rows} disabled={list.length === 0} />
      {list.length === 0 && <Empty>Aucune opération.</Empty>}
      {list.slice(0, shown).map((row) => (
        <div key={row.id} className="line" style={{ gridTemplateColumns: "1fr" }}>
          <div>
            <strong>{row.productName || label(row.kind)}</strong> <span className="badge">{label(row.kind)}</span>
            <div>{row.summary}</div>
            <div className="muted">{formatDateTimeFr(row.at)} · {row.sellerName || "auteur inconnu"}</div>
          </div>
        </div>
      ))}
      {list.length > shown && <button type="button" className="ghost no-print" onClick={() => setShown((count) => count + 80)}>Afficher plus ({list.length - shown})</button>}
    </div>
  );
}
