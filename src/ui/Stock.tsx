import { useMemo, useState } from "react";
import { can } from "../domain/permissions";
import { FORBIDDEN_TEXT } from "./permissions";
import { Link, useSearchParams } from "react-router-dom";
import { receiveStock } from "../domain/costing";
import { abidjanDateISO, formatDateFr } from "../domain/dates";
import { createId } from "../domain/id";
import { INITIAL_SUPPLIER } from "../domain/importProducts";
import { formatFcfa } from "../domain/money";
import { supplierNames } from "../domain/suppliers";
import { formatQty, formatQtyUnit } from "../domain/units";
import type { StockEntry, StockEntryInput } from "../domain/types";
import { validateStockEntry } from "../domain/validate";
import { saveDelivery, saveStockCost } from "../db/repository";
import { useAdjustments, useAllSales, useEntries, useProducts, useSuppliers } from "./hooks";
import { entryRows } from "../domain/stockExport";
import { ExcelButton } from "./ExcelButton";
import { usePaging } from "./Pager";
import { StockCount } from "./StockCount";
import { StockMovements } from "./StockMovements";
import { StockOut } from "./StockOut";
import { StockOverview } from "./StockOverview";
import { useSession } from "./session";

type Tab = "overview" | "entries" | "movements";

const TABS: { id: Tab; label: string; param: string }[] = [
  { id: "overview", label: "Vue d'ensemble", param: "ensemble" },
  { id: "entries", label: "Entrées", param: "entrees" },
  { id: "movements", label: "Mouvements", param: "mouvements" },
];

export function StockPage() {
  const { seller } = useSession();
  const products = useProducts() ?? [];
  const entries = useEntries() ?? [];
  const adjustments = useAdjustments() ?? [];
  // Movements keep the cancelled sales: the sale and the goods taken back both show, and cancel out.
  const sales = useAllSales() ?? [];
  const supplierRows = useSuppliers() ?? [];
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<"entry" | "out" | "count" | null>(null);
  const sorted = useMemo(() => entries.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)), [entries]);
  const { shown: recent, pager: entriesPager } = usePaging(sorted, [10, 25, 50, 100], 25, "Entrées par page");
  if (seller.role !== "owner") return <p>La gestion du stock est réservée au gérant.</p>;
  if (!can(seller, "stock")) return <p>{FORBIDDEN_TEXT}</p>;

  const tab = TABS.find((item) => item.param === params.get("onglet"))?.id ?? "overview";
  const suppliers = supplierNames(supplierRows, entries.map((entry) => entry.supplierName)).filter((name) => name !== INITIAL_SUPPLIER);
  const missing = entries.filter((entry) => entry.costMissing).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Stock</h2>
        </div>
        <div className="actions">
          <button type="button" className="ghost" onClick={() => setDialog("count")} disabled={products.length === 0}>Comptage</button>
          <button type="button" className="ghost" onClick={() => setDialog("out")} disabled={products.length === 0}>Sortie</button>
          <button type="button" className="primary" onClick={() => setDialog("entry")} disabled={products.length === 0}>Nouvelle entrée</button>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Sections du stock" style={{ marginBottom: 12, width: "fit-content", maxWidth: "100%", overflowX: "auto" }}>
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setParams(item.id === "overview" ? {} : { onglet: item.param })}>
            {item.label}
          </button>
        ))}
      </div>
      {products.length === 0 && <p className="muted">Ajoutez d'abord un produit. <Link to="/produits/nouveau">Nouveau produit</Link></p>}

      {tab === "overview" && (
        <>
          {missing.length > 0 && (
            <p className="alert" role="status" style={{ marginBottom: 10 }}>
              {missing.length} entrée{missing.length > 1 ? "s" : ""} sans prix d'achat. <button type="button" className="text-btn" style={{ minHeight: 0 }} onClick={() => setParams({ onglet: "entrees" })}>Compléter</button>
            </p>
          )}
          <StockOverview products={products} />
        </>
      )}

      {tab === "entries" && (
        <>
          {missing.length > 0 && <MissingCosts entries={missing} seller={seller} />}
          <div className="actions" style={{ marginBottom: 8 }}>
            <ExcelButton rows={() => entryRows(sorted)} sheet="Entrées" file="entrees-stock" disabled={sorted.length === 0} title="Exporte toutes les entrées de stock au format Excel" />
          </div>
          <div className="grid-2">
            {recent.map((entry) => (
              <article key={entry.id} className="ticket" style={{ padding: 12, boxShadow: "none" }}>
                <div className="row-between">
                  <strong>{entry.productName}</strong>
                  <span>{formatQtyUnit(entry.quantity, entry.unitName)}</span>
                </div>
                <p className="muted">
                  {entry.supplierName} · {formatDateFr(entry.businessDate)} ·{" "}
                  {entry.costMissing ? <span className="badge warn">Prix d'achat manquant</span> : `${formatFcfa(entry.purchaseCost ?? 0)} / ${entry.unitName}`}
                </p>
                {entry.expiryDate && <p className="muted">Péremption {formatDateFr(entry.expiryDate)}</p>}
              </article>
            ))}
          </div>
          {recent.length === 0 && <p className="muted">Aucune entrée pour le moment.</p>}
          {entriesPager}
        </>
      )}

      {tab === "movements" && <StockMovements products={products} entries={entries} adjustments={adjustments} sales={sales} />}

      {dialog === "entry" && <EntryForm products={products} suppliers={suppliers} onClose={() => setDialog(null)} sellerId={seller.id} sellerName={seller.name} />}
      {dialog === "out" && <StockOut products={products} seller={seller} onClose={() => setDialog(null)} />}
      {dialog === "count" && <StockCount products={products} seller={seller} onClose={() => setDialog(null)} />}
    </div>
  );
}

function MissingCosts({ entries, seller }: { entries: StockEntry[]; seller: { id: string; name: string } }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const { shown, pager } = usePaging(entries, [10, 25, 50], 10, "Prix manquants par page");

  async function complete(entry: StockEntry) {
    const raw = (values[entry.id] ?? "").trim();
    const cost = Number(raw);
    if (raw === "" || !Number.isInteger(cost) || cost < 0) {
      setErrors((current) => ({ ...current, [entry.id]: "Entrez un nombre entier de francs CFA." }));
      return;
    }
    setBusy(entry.id);
    try {
      await saveStockCost(entry.id, cost, seller);
      setErrors((current) => ({ ...current, [entry.id]: "" }));
    } catch (caught) {
      setErrors((current) => ({ ...current, [entry.id]: caught instanceof Error ? caught.message : "Enregistrement impossible." }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card" style={{ marginBottom: 12, borderColor: "var(--warn)" }} aria-label="Prix d'achat manquants">
      <h3>{entries.length} entrée{entries.length > 1 ? "s" : ""} sans prix d'achat</h3>
      <p className="muted">Tant qu'ils manquent, le coût moyen et les bénéfices de ces produits sont incomplets. Une fois le prix saisi, ils sont recalculés.</p>
      {shown.map((entry) => (
        <div key={entry.id} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <strong>{entry.productName}</strong>
            <div className="muted">{formatQtyUnit(entry.quantity, entry.unitName)} · {entry.supplierName} · {formatDateFr(entry.businessDate)}</div>
            {errors[entry.id] && <div style={{ color: "var(--danger)" }}>{errors[entry.id]}</div>}
          </div>
          <div className="actions" style={{ flexWrap: "nowrap" }}>
            <input
              aria-label={`Prix d'achat de ${entry.productName} par ${entry.unitName}`}
              value={values[entry.id] ?? ""}
              onChange={(event) => setValues((current) => ({ ...current, [entry.id]: event.target.value }))}
              inputMode="numeric"
              placeholder={`F / ${entry.unitName}`}
              style={{ width: 110, minHeight: 36 }}
            />
            <button type="button" className="primary" disabled={busy === entry.id} onClick={() => void complete(entry)}>OK</button>
          </div>
        </div>
      ))}
      {pager}
    </section>
  );
}

type ProductList = ReturnType<typeof useProducts> extends infer T ? Exclude<T, undefined> : never;

interface DraftLine {
  key: string;
  productId: string;
  unitId: string;
  quantity: string;
  cost: string;
  expiry: string;
}

function newLine(products: ProductList, productId = ""): DraftLine {
  const product = products.find((item) => item.id === productId) ?? products[0];
  return { key: createId(), productId: product?.id ?? "", unitId: product?.units[0]?.id ?? "", quantity: "1", cost: "", expiry: "" };
}

function EntryForm({
  products,
  suppliers,
  onClose,
  sellerId,
  sellerName,
}: {
  products: ProductList;
  suppliers: string[];
  onClose: () => void;
  sellerId: string;
  sellerName: string;
}) {
  const [supplier, setSupplier] = useState("");
  const [businessDate, setBusinessDate] = useState(abidjanDateISO());
  const [lines, setLines] = useState<DraftLine[]>(() => [newLine(products)]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function update(key: string, patch: Partial<DraftLine>) {
    setLines((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function previewOf(line: DraftLine) {
    const product = products.find((item) => item.id === line.productId);
    const unit = product?.units.find((item) => item.id === line.unitId);
    const qty = Number(line.quantity);
    if (!product || !unit || !(qty > 0)) return null;
    const base = qty * unit.factor;
    if (line.cost.trim() === "") return { product, stock: product.stockBase + base, cost: null as number | null };
    const purchase = Number(line.cost);
    if (!(purchase >= 0)) return null;
    const next = receiveStock(product.stockBase, product.avgCost, base, qty * purchase);
    return { product, stock: next.stockBase, cost: next.avgCost as number | null };
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const now = Date.now();
    const deliveryId = createId();
    const inputs: StockEntryInput[] = [];
    for (const [index, line] of lines.entries()) {
      const product = products.find((item) => item.id === line.productId);
      const unit = product?.units.find((item) => item.id === line.unitId);
      if (!product || !unit) {
        setError(`Ligne ${index + 1} : choisissez un produit.`);
        return;
      }
      const input: StockEntryInput = {
        id: createId(),
        createdAt: new Date(now + index).toISOString(),
        businessDate,
        productId: product.id,
        productName: product.name,
        supplierName: supplier.trim(),
        unitId: unit.id,
        unitName: unit.name,
        factor: unit.factor,
        quantity: Number(line.quantity),
        purchaseCost: line.cost.trim() === "" ? null : Number(line.cost),
        expiryDate: line.expiry || null,
        sellerId,
        sellerName,
        deliveryId,
      };
      const message = validateStockEntry(input);
      if (message) {
        setError(lines.length > 1 ? `Ligne ${index + 1} (${product.name}) : ${message}` : message);
        return;
      }
      inputs.push(input);
    }
    setBusy(true);
    try {
      await saveDelivery(inputs);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Entrée impossible.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="entry-title" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void save(event)} style={{ width: "min(640px, 100%)" }}>
        <h2 id="entry-title">Bon de livraison</h2>
        <div className="form-grid two">
          <label className="field">
            <span>Fournisseur</span>
            <input value={supplier} onChange={(event) => setSupplier(event.target.value)} list="fournisseurs" required placeholder="Ex. Marché de Marcory" />
            <datalist id="fournisseurs">{suppliers.map((name) => <option key={name} value={name} />)}</datalist>
          </label>
          <label className="field"><span>Date d'entrée</span><input type="date" value={businessDate} onChange={(event) => setBusinessDate(event.target.value)} required /></label>
        </div>
        {lines.map((line, index) => {
          const product = products.find((item) => item.id === line.productId);
          const preview = previewOf(line);
          return (
            <div className="unit-card" key={line.key}>
              <label className="field">
                <span>Produit{lines.length > 1 ? ` ${index + 1}` : ""}</span>
                <select aria-label={`Produit ${index + 1}`} value={line.productId} onChange={(event) => {
                  const next = products.find((item) => item.id === event.target.value);
                  update(line.key, { productId: event.target.value, unitId: next?.units[0]?.id ?? "" });
                }}>
                  {products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <div className="form-grid two">
                <label className="field">
                  <span>Unité</span>
                  <select aria-label={`Unité ${index + 1}`} value={line.unitId} onChange={(event) => update(line.key, { unitId: event.target.value })}>
                    {product?.units.map((item) => <option key={item.id} value={item.id}>{item.name} (×{formatQty(item.factor)})</option>)}
                  </select>
                </label>
                <label className="field"><span>Quantité</span><input aria-label={`Quantité ${index + 1}`} type="number" min="0" step="any" value={line.quantity} onChange={(event) => update(line.key, { quantity: event.target.value })} required /></label>
                <label className="field"><span>Prix d'achat unitaire (facultatif)</span><input aria-label={`Prix d'achat ${index + 1}`} value={line.cost} onChange={(event) => update(line.key, { cost: event.target.value })} inputMode="numeric" /></label>
                <label className="field"><span>Péremption (facultatif)</span><input type="date" value={line.expiry} onChange={(event) => update(line.key, { expiry: event.target.value })} /></label>
              </div>
              {preview && (
                <p className="muted">
                  Stock après entrée : {formatQtyUnit(preview.stock, preview.product.baseUnitName)}.{" "}
                  {preview.cost === null ? "Sans prix d'achat, le coût moyen ne change pas." : `Nouveau CUMP : ${formatFcfa(preview.cost)} / ${preview.product.baseUnitName}.`}
                </p>
              )}
              {lines.length > 1 && <button type="button" className="text-btn" onClick={() => setLines((rows) => rows.filter((row) => row.key !== line.key))}>Retirer la ligne</button>}
            </div>
          );
        })}
        <button type="button" className="text-btn" onClick={() => setLines((rows) => [...rows, newLine(products)])}>Ajouter un produit</button>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button className="primary" type="submit" disabled={busy}>{busy ? "Enregistrement…" : lines.length > 1 ? `Enregistrer les ${lines.length} lignes` : "Enregistrer l'entrée"}</button>
          <button type="button" className="text-btn" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </div>
  );
}
