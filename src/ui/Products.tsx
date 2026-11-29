import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CATEGORIES, type Product, type ProductInput, type ProductUnit } from "../domain/types";
import { abidjanDateISO } from "../domain/dates";
import { createId } from "../domain/id";
import { INITIAL_SUPPLIER } from "../domain/importProducts";
import { stockStatus } from "../domain/inventory";
import { formatFcfa } from "../domain/money";
import { similarNames } from "../domain/names";
import { suggestThreshold } from "../domain/rotation";
import { effectiveThreshold, isBelowCost, unitsBelowCost } from "../domain/stock";
import type { StockEntryInput } from "../domain/types";
import { formatQty, formatQtyUnit } from "../domain/units";
import { validateProduct } from "../domain/validate";
import { saveProduct, saveProductWithStock } from "../db/repository";
import { BarcodeScanner } from "./BarcodeScanner";
import { useProducts, useSales } from "./hooks";
import { useSession } from "./session";

type StatusFilter = "all" | "out" | "low";
type Sort = "name" | "price-asc" | "price-desc" | "stock-asc" | "stock-desc";

const SORTS: { id: Sort; label: string }[] = [
  { id: "name", label: "Nom (A–Z)" },
  { id: "price-asc", label: "Prix croissant" },
  { id: "price-desc", label: "Prix décroissant" },
  { id: "stock-asc", label: "Stock croissant" },
  { id: "stock-desc", label: "Stock décroissant" },
];

function basePrice(product: Product): number {
  return (product.units.find((unit) => unit.factor === 1) ?? product.units[0]).salePrice;
}

export function ProductsPage() {
  const { seller } = useSession();
  const products = useProducts() ?? [];
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Tous");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sort, setSort] = useState<Sort>("name");
  const owner = seller.role === "owner";

  const categories = useMemo(() => ["Tous", ...new Set(products.map((product) => product.category))], [products]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = products
      .filter((product) => !needle || product.name.toLowerCase().includes(needle) || product.barcode.includes(needle))
      .filter((product) => category === "Tous" || product.category === category)
      .filter((product) => status === "all" || stockStatus(product) === status);
    const by: Record<Sort, (a: Product, b: Product) => number> = {
      name: (a, b) => a.name.localeCompare(b.name, "fr"),
      "price-asc": (a, b) => basePrice(a) - basePrice(b),
      "price-desc": (a, b) => basePrice(b) - basePrice(a),
      "stock-asc": (a, b) => a.stockBase - b.stockBase,
      "stock-desc": (a, b) => b.stockBase - a.stockBase,
    };
    return list.slice().sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name, "fr"));
  }, [products, query, category, status, sort]);

  const outCount = products.filter((product) => stockStatus(product) === "out").length;
  const lowCount = products.filter((product) => stockStatus(product) === "low").length;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Produits</h2>
          <p className="lede">{visible.length === products.length ? `${products.length} article${products.length > 1 ? "s" : ""}` : `${visible.length} sur ${products.length} articles`}</p>
        </div>
        {owner && (
          <div className="actions">
            <Link className="ghost" to="/produits/import" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Importer</Link>
            <Link className="primary" to="/produits/nouveau" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Nouveau produit</Link>
          </div>
        )}
      </div>
      <div className="toolbar">
        <input className="search" type="search" aria-label="Filtrer les produits" placeholder="Nom ou code-barres" value={query} onChange={(event) => setQuery(event.target.value)} />
        <select aria-label="Trier" value={sort} onChange={(event) => setSort(event.target.value as Sort)} style={{ minHeight: 36, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px" }}>
          {SORTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </div>
      <div className="chips chips-wrap" aria-label="Catégories">
        {categories.map((item) => (
          <button key={item} type="button" className={item === category ? "chip on" : "chip"} onClick={() => setCategory(item)}>{item}</button>
        ))}
      </div>
      <div className="chips chips-wrap" aria-label="État du stock" style={{ marginTop: 6 }}>
        <button type="button" className={status === "all" ? "chip on" : "chip"} onClick={() => setStatus("all")}>Tous</button>
        <button type="button" className={status === "out" ? "chip on" : "chip"} onClick={() => setStatus("out")}>Ruptures ({outCount})</button>
        <button type="button" className={status === "low" ? "chip on" : "chip"} onClick={() => setStatus("low")}>Stock bas ({lowCount})</button>
      </div>
      <div className="product-list" style={{ marginTop: 12 }}>
        {visible.length === 0 && <p className="muted">Aucun produit ne correspond.</p>}
        {visible.map((product) => {
          const state = stockStatus(product);
          return (
            <article key={product.id} className="product-card">
              <h3>{owner ? <Link to={`/produits/${product.id}`}>{product.name}</Link> : product.name}</h3>
              <div className="price">{formatFcfa(basePrice(product))}</div>
              <p className="meta">
                {product.category} · {formatQtyUnit(product.stockBase, product.baseUnitName)}{" "}
                {state === "out" && <span className="badge danger">Rupture</span>}
                {state === "low" && <span className="badge warn">Stock bas</span>}
                {owner && isBelowCost(product) && <> <span className="badge danger" title={`Coût moyen : ${formatFcfa(product.avgCost)} / ${product.baseUnitName}`}>Prix ≤ coût</span></>}
              </p>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function ProductFormPage() {
  const { seller } = useSession();
  const products = useProducts();
  const params = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const existing = products?.find((product) => product.id === params.id);
  if (seller.role !== "owner") return <p>Réservé au gérant.</p>;
  if (products === undefined) return <p>Chargement…</p>;
  if (params.id && !existing) return <p>Produit introuvable. <Link to="/produits">Retour</Link></p>;
  return <ProductForm key={existing?.id ?? "new"} initialBarcode={search.get("code") ?? ""} existing={existing} products={products} onDone={() => navigate("/produits")} />;
}

interface ExtraUnit {
  id: string;
  name: string;
  factor: string;
  price: string;
  /** The price was filled in from the factor: it follows the factor until the user types one. */
  auto: boolean;
}

const UNIT_PRESETS = ["Carton", "Sac", "Paquet", "Pack", "Caisse", "Bidon"];

function ProductForm({ existing, initialBarcode, products, onDone }: { existing?: Product; initialBarcode: string; products: Product[]; onDone: () => void }) {
  const { seller, settings } = useSession();
  const sales = useSales() ?? [];
  const [name, setName] = useState(existing?.name ?? "");
  const [category, setCategory] = useState(existing?.category ?? CATEGORIES[0]);
  const [barcode, setBarcode] = useState(existing?.barcode || initialBarcode);
  const [baseUnitName, setBaseUnitName] = useState(existing?.baseUnitName ?? "pièce");
  const [threshold, setThreshold] = useState(existing?.thresholdOverride === null || existing === undefined ? "" : String(existing.thresholdOverride));
  const [price, setPrice] = useState(String(existing?.units.find((unit) => unit.factor === 1)?.salePrice ?? ""));
  const [extras, setExtras] = useState<ExtraUnit[]>(
    () => (existing?.units.filter((unit) => Math.abs(unit.factor - 1) > 1e-9) ?? []).map((unit) => ({
      id: unit.id,
      name: unit.name,
      factor: String(unit.factor),
      price: String(unit.salePrice),
      auto: false,
    })),
  );
  const [initialQty, setInitialQty] = useState("");
  const [initialCost, setInitialCost] = useState("");
  const [scan, setScan] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const baseUnitId = useMemo(() => existing?.units.find((unit) => Math.abs(unit.factor - 1) < 1e-9)?.id ?? createId(), [existing]);

  const categoryDefault = effectiveThreshold(null, category, settings?.categoryThresholds);
  const suggestion = existing ? suggestThreshold(sales, existing.id) : null;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const units: ProductUnit[] = [
      { id: baseUnitId, name: baseUnitName.trim(), factor: 1, salePrice: Number(price) },
      ...extras.map((extra) => ({ id: extra.id, name: extra.name.trim(), factor: Number(extra.factor), salePrice: Number(extra.price) })),
    ];
    const thresholdText = threshold.trim().replace(",", ".");
    const input: ProductInput = {
      id: existing?.id ?? createId(),
      name: name.trim(),
      category,
      barcode: barcode.trim(),
      baseUnitName: baseUnitName.trim(),
      lowStockThreshold: thresholdText === "" ? null : Number(thresholdText),
      units,
      updatedAt: new Date().toISOString(),
      archived: false,
      updatedBy: { id: seller.id, name: seller.name },
    };
    const message = validateProduct(input);
    if (message) {
      setError(message);
      return;
    }
    const close = similarNames(input.name, products, existing?.id);
    if (close.length && !existing) {
      const list = close.slice(0, 3).map((item) => `« ${item} »`).join(", ");
      if (!window.confirm(`Un produit au nom identique ou très proche existe déjà : ${list}. Créer quand même celui-ci ?`)) return;
    }
    let entry: StockEntryInput | null = null;
    const quantity = initialQty.trim() === "" ? 0 : Number(initialQty.replace(",", "."));
    if (!existing) {
      if (!Number.isFinite(quantity) || quantity < 0) {
        setError("La quantité en stock est invalide.");
        return;
      }
      const costText = initialCost.trim();
      const cost = costText === "" ? null : Number(costText);
      if (quantity > 0) {
        if (cost !== null && (!Number.isInteger(cost) || cost < 0)) {
          setError("Le prix d'achat doit être un nombre entier de francs CFA.");
          return;
        }
        entry = {
          id: createId(),
          createdAt: input.updatedAt,
          businessDate: abidjanDateISO(),
          productId: input.id,
          productName: input.name,
          supplierName: INITIAL_SUPPLIER,
          unitId: baseUnitId,
          unitName: input.baseUnitName,
          factor: 1,
          quantity,
          purchaseCost: cost,
          expiryDate: null,
          sellerId: seller.id,
          sellerName: seller.name,
        };
      }
    }
    const knownCost = existing ? existing.avgCost : entry?.purchaseCost ?? 0;
    const below = unitsBelowCost(units, knownCost);
    if (below.length) {
      const list = below.map((unit) => `${unit.name} (${formatFcfa(unit.salePrice)}, coût ${formatFcfa(Math.round(knownCost * unit.factor))})`).join(", ");
      if (!window.confirm(`Attention : prix de vente inférieur ou égal au coût pour ${list}. Enregistrer quand même ?`)) return;
    }
    setBusy(true);
    try {
      if (existing) await saveProduct(input);
      else await saveProductWithStock(input, entry);
      onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Enregistrement impossible.");
      setBusy(false);
    }
  }

  async function archive() {
    if (!existing) return;
    if (!window.confirm(`Retirer ${existing.name} du catalogue ? L'historique des ventes est conservé.`)) return;
    await saveProduct({
      id: existing.id,
      name: existing.name,
      category: existing.category,
      barcode: existing.barcode,
      baseUnitName: existing.baseUnitName,
      lowStockThreshold: existing.thresholdOverride,
      units: existing.units,
      archived: true,
      updatedAt: new Date().toISOString(),
      updatedBy: { id: seller.id, name: seller.name },
    });
    onDone();
  }

  function addExtra(presetName = "") {
    setExtras((rows) => [...rows, { id: createId(), name: presetName, factor: "", price: "", auto: true }]);
  }

  function updateExtra(index: number, patch: Partial<ExtraUnit>) {
    setExtras((rows) => rows.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      const next = { ...row, ...patch };
      if (patch.factor !== undefined && next.auto) {
        const factor = Number(patch.factor.replace(",", "."));
        const unitPrice = Number(price);
        next.price = factor > 0 && unitPrice > 0 ? String(Math.round(factor * unitPrice)) : "";
      }
      if (patch.price !== undefined) next.auto = false;
      return next;
    }));
  }

  return (
    <form onSubmit={(event) => void save(event)}>
      <div className="page-head">
        <div>
          <h2>{existing ? "Modifier le produit" : "Nouveau produit"}</h2>
        </div>
        <Link to="/produits">Retour aux produits</Link>
      </div>
      {existing && <p className="ok-note">Stock actuel : {formatQtyUnit(existing.stockBase, existing.baseUnitName)}. CUMP : {formatFcfa(existing.avgCost)} / {existing.baseUnitName}.</p>}
      <div className="form-grid two">
        <label className="field"><span>Nom</span><input value={name} onChange={(event) => setName(event.target.value)} required placeholder="Ex. Eau minérale Awa" /></label>
        <label className="field">
          <span>Catégorie</span>
          <select aria-label="Catégorie" value={category} onChange={(event) => setCategory(event.target.value)}>
            {CATEGORIES.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Code-barres</span>
        <input value={barcode} onChange={(event) => setBarcode(event.target.value)} inputMode="numeric" />
      </label>
      <button type="button" className="text-btn" onClick={() => setScan(true)}>Scanner le code-barres</button>
      <div className="form-grid two">
        <label className="field"><span>Unité de base</span><input value={baseUnitName} onChange={(event) => setBaseUnitName(event.target.value)} required /></label>
        <label className="field"><span>Prix de vente</span><input value={price} onChange={(event) => setPrice(event.target.value)} inputMode="numeric" required /></label>
        <label className="field">
          <span>Seuil d'alerte</span>
          <input value={threshold} onChange={(event) => setThreshold(event.target.value)} inputMode="decimal" placeholder={`Auto (${formatQty(categoryDefault)})`} aria-describedby="threshold-help" />
          <small id="threshold-help" className="muted">
            Vide : suit le seuil de la catégorie « {category} » ({formatQty(categoryDefault)}).
            {suggestion !== null && (
              <> Suggestion d'après les ventes des 30 derniers jours : {formatQty(suggestion)}.{" "}
                <button type="button" className="text-btn" style={{ minHeight: 0, display: "inline" }} onClick={() => setThreshold(String(suggestion))}>Appliquer</button></>
            )}
          </small>
        </label>
      </div>
      {!existing && (
        <div className="form-grid two">
          <label className="field"><span>Quantité en stock (facultatif)</span><input value={initialQty} onChange={(event) => setInitialQty(event.target.value)} inputMode="decimal" placeholder="0" /></label>
          {initialQty.trim() !== "" && Number(initialQty.replace(",", ".")) > 0 && (
            <label className="field"><span>Prix d'achat par {baseUnitName || "unité"} (facultatif)</span><input value={initialCost} onChange={(event) => setInitialCost(event.target.value)} inputMode="numeric" /></label>
          )}
        </div>
      )}
      <h3>Autres unités de vente</h3>
      <p className="muted">Un carton, un sac, un paquet… Le facteur dit combien d'{baseUnitName || "unités de base"} il contient. Le stock reste compté en {baseUnitName || "unité de base"}, donc on peut aussi vendre à l'unité.</p>
      {extras.map((extra, index) => {
        const factor = Number(extra.factor.replace(",", "."));
        return (
          <div className="unit-card" key={extra.id}>
            <div className="form-grid two">
              <label className="field"><span>Nom de l'unité</span><input value={extra.name} onChange={(event) => updateExtra(index, { name: event.target.value })} placeholder="paquet de 6" /></label>
              <label className="field"><span>Facteur</span><input value={extra.factor} onChange={(event) => updateExtra(index, { factor: event.target.value })} inputMode="decimal" placeholder="6" /></label>
              <label className="field"><span>Prix de cette unité</span><input value={extra.price} onChange={(event) => updateExtra(index, { price: event.target.value })} inputMode="numeric" /></label>
            </div>
            {factor > 0 && (
              <p className="muted">
                1 {extra.name.trim() || "unité"} = {formatQtyUnit(factor, baseUnitName || "unité")}
                {Number(price) > 0 && Number(extra.price) > 0 && <> · {formatFcfa(Number(extra.price) / factor)} par {baseUnitName || "unité"}</>}
              </p>
            )}
            <button type="button" className="text-btn" onClick={() => setExtras((rows) => rows.filter((_, row) => row !== index))}>Retirer l'unité</button>
          </div>
        );
      })}
      <div className="chips chips-wrap" aria-label="Ajouter une unité">
        {UNIT_PRESETS.map((preset) => <button key={preset} type="button" className="chip" onClick={() => addExtra(preset.toLowerCase())}>+ {preset}</button>)}
        <button type="button" className="chip" onClick={() => addExtra()}>+ Autre</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="actions" style={{ marginTop: 12 }}>
        <button className="primary" type="submit" disabled={busy}>Enregistrer le produit</button>
        {existing && <button type="button" className="danger-btn" onClick={() => void archive()}>Retirer du catalogue</button>}
      </div>
      {scan && <BarcodeScanner onClose={() => setScan(false)} onDetect={(code) => { setBarcode(code); setScan(false); }} />}
    </form>
  );
}
