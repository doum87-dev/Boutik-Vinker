import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CATEGORIES, type ProductInput, type ProductUnit } from "../domain/types";
import { createId } from "../domain/id";
import { formatFcfa } from "../domain/money";
import { exportProductsCsv } from "../domain/productImport";
import { isLowStock } from "../domain/stock";
import { formatQty } from "../domain/units";
import { validateProduct } from "../domain/validate";
import { saveProduct } from "../db/repository";
import { BarcodeScanner } from "./BarcodeScanner";
import { downloadTextFile } from "./download";
import { useProducts } from "./hooks";
import { CatalogueDialog, CsvImportDialog } from "./ProductImportDialogs";
import { useSession } from "./session";

export function ProductsPage() {
  const { seller } = useSession();
  const products = useProducts() ?? [];
  const [query, setQuery] = useState("");
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const owner = seller.role === "owner";
  const visible = products.filter((product) => product.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Produits</h2>
          <p className="lede">{products.length} article{products.length > 1 ? "s" : ""} au catalogue.</p>
        </div>
      </div>
      {owner && (
        <div className="actions owner-actions">
          <Link className="primary" to="/produits/nouveau" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Nouveau produit</Link>
          <button type="button" className="primary" onClick={() => setCatalogueOpen(true)}>Charger le catalogue de départ</button>
          <button type="button" onClick={() => setCsvOpen(true)}>Importer un CSV</button>
          <button type="button" onClick={() => downloadTextFile("produits-boutik-vinker.csv", exportProductsCsv(products))}>Exporter en CSV</button>
        </div>
      )}
      {catalogueOpen && <CatalogueDialog onClose={() => setCatalogueOpen(false)} onDone={() => setCatalogueOpen(false)} />}
      {csvOpen && <CsvImportDialog onClose={() => setCsvOpen(false)} onDone={() => setCsvOpen(false)} />}
      <input className="search" type="search" aria-label="Filtrer les produits" placeholder="Filtrer" value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="product-list" style={{ marginTop: 12 }}>
        {visible.map((product) => {
          const base = product.units.find((unit) => unit.factor === 1) ?? product.units[0];
          return (
            <article key={product.id} className="product-card">
              <h3>{seller.role === "owner" ? <Link to={`/produits/${product.id}`}>{product.name}</Link> : product.name}</h3>
              <div className="price">{formatFcfa(base.salePrice)}</div>
              <p className="meta">{product.category} · {formatQty(product.stockBase)} {product.baseUnitName} {isLowStock(product) && "· stock bas"}</p>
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
  return <ProductForm key={existing?.id ?? "new"} initialBarcode={search.get("code") ?? ""} existing={existing} onDone={() => navigate("/produits")} />;
}

function ProductForm({ existing, initialBarcode, onDone }: { existing?: ProductInput & { stockBase: number; avgCost: number }; initialBarcode: string; onDone: () => void }) {
  const [name, setName] = useState(existing?.name ?? "");
  const [category, setCategory] = useState(existing?.category ?? CATEGORIES[0]);
  const [barcode, setBarcode] = useState(existing?.barcode || initialBarcode);
  const [baseUnitName, setBaseUnitName] = useState(existing?.baseUnitName ?? "pièce");
  const [threshold, setThreshold] = useState(String(existing?.lowStockThreshold ?? 5));
  const [basePrice, setBasePrice] = useState(String(existing?.units.find((unit) => unit.factor === 1)?.salePrice ?? ""));
  const [extras, setExtras] = useState<Array<{ id: string; name: string; factor: string; price: string }>>(
    () => (existing?.units.filter((unit) => Math.abs(unit.factor - 1) > 1e-9) ?? []).map((unit) => ({
      id: unit.id,
      name: unit.name,
      factor: String(unit.factor),
      price: String(unit.salePrice),
    })),
  );
  const [scan, setScan] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const baseUnitId = useMemo(() => existing?.units.find((unit) => Math.abs(unit.factor - 1) < 1e-9)?.id ?? createId(), [existing]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const units: ProductUnit[] = [
      { id: baseUnitId, name: baseUnitName.trim(), factor: 1, salePrice: Number(basePrice) },
      ...extras.map((extra) => ({ id: extra.id, name: extra.name.trim(), factor: Number(extra.factor), salePrice: Number(extra.price) })),
    ];
    const input: ProductInput = {
      id: existing?.id ?? createId(),
      name: name.trim(),
      category,
      barcode: barcode.trim(),
      baseUnitName: baseUnitName.trim(),
      lowStockThreshold: Number(threshold),
      units,
      updatedAt: new Date().toISOString(),
      archived: false,
    };
    const message = validateProduct(input);
    if (message) {
      setError(message);
      return;
    }
    setBusy(true);
    try {
      await saveProduct(input);
      onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Enregistrement impossible.");
      setBusy(false);
    }
  }

  async function archive() {
    if (!existing) return;
    if (!window.confirm(`Retirer ${existing.name} du catalogue ? L'historique des ventes est conservé.`)) return;
    await saveProduct({ ...existing, archived: true, updatedAt: new Date().toISOString() });
    onDone();
  }

  return (
    <form onSubmit={(event) => void save(event)}>
      <div className="page-head">
        <div>
          <h2>{existing ? "Modifier le produit" : "Nouveau produit"}</h2>
          <p className="lede">L'unité de base porte le stock. Les autres unités se convertissent toutes seules.</p>
        </div>
        <Link to="/produits">Retour aux produits</Link>
      </div>
      {existing && <p className="ok-note">Stock actuel : {formatQty(existing.stockBase)} {existing.baseUnitName}. CUMP : {formatFcfa(existing.avgCost)} / {existing.baseUnitName}.</p>}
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
        <label className="field"><span>Prix de vente</span><input value={basePrice} onChange={(event) => setBasePrice(event.target.value)} inputMode="numeric" required /></label>
        <label className="field"><span>Seuil d'alerte</span><input value={threshold} onChange={(event) => setThreshold(event.target.value)} inputMode="decimal" required /></label>
      </div>
      <h3>Autres unités</h3>
      <p className="lede">Exemple : paquet de 6, facteur 6, si l'unité de base est la bouteille. Ou sac de 25 kg, facteur 25.</p>
      {extras.map((extra, index) => (
        <div className="unit-card" key={extra.id}>
          <div className="form-grid two">
            <label className="field"><span>Nom de l'unité</span><input value={extra.name} onChange={(event) => updateExtra(index, { name: event.target.value })} placeholder="paquet de 6" /></label>
            <label className="field"><span>Facteur</span><input value={extra.factor} onChange={(event) => updateExtra(index, { factor: event.target.value })} inputMode="decimal" /></label>
            <label className="field"><span>Prix de cette unité</span><input value={extra.price} onChange={(event) => updateExtra(index, { price: event.target.value })} inputMode="numeric" /></label>
          </div>
          <button type="button" className="text-btn" onClick={() => setExtras((rows) => rows.filter((_, row) => row !== index))}>Retirer l'unité</button>
        </div>
      ))}
      <button type="button" className="text-btn" onClick={() => setExtras((rows) => [...rows, { id: createId(), name: "", factor: "", price: "" }])}>Ajouter une unité</button>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="actions" style={{ marginTop: 12 }}>
        <button className="primary green" type="submit" disabled={busy}>Enregistrer le produit</button>
        {existing && <button type="button" className="danger-btn" onClick={() => void archive()}>Retirer du catalogue</button>}
      </div>
      {scan && <BarcodeScanner onClose={() => setScan(false)} onDetect={(code) => { setBarcode(code); setScan(false); }} />}
    </form>
  );

  function updateExtra(index: number, patch: Partial<{ name: string; factor: string; price: string }>) {
    setExtras((rows) => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  }
}
