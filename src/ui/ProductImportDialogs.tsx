import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { db } from "../db/db";
import { saveProducts } from "../db/repository";
import { STARTER_CATALOGUE } from "../domain/catalogue";
import { createId } from "../domain/id";
import { formatFcfa } from "../domain/money";
import { normalizeName, parseProductCsv, planCatalogueImport, productCsvTemplate } from "../domain/productImport";
import { downloadTextFile } from "./download";

export function CatalogueDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const rows = useLiveQuery(() => db.products.toArray(), []);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const blocked = new Set((rows ?? []).map((product) => normalizeName(product.name)));
  const importable = STARTER_CATALOGUE.filter((article) => !blocked.has(normalizeName(article.name)));
  const selected = picked ?? new Set(importable.map((article) => article.key));
  const chosen = importable.filter((article) => selected.has(article.key)).length;
  const allOn = importable.length > 0 && importable.every((article) => selected.has(article.key));

  function toggle(key: string) {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setPicked(next);
  }

  async function confirm() {
    if (!rows) return;
    setBusy(true);
    setError(null);
    try {
      const plan = planCatalogueImport({
        articles: STARTER_CATALOGUE,
        selectedKeys: selected,
        existingNames: rows.map((product) => product.name),
        now: new Date().toISOString(),
        createId,
      });
      if (!plan.products.length) {
        setError("Rien à importer : ces articles sont déjà au catalogue, ou aucun n'est coché.");
        setBusy(false);
        return;
      }
      await saveProducts(plan.products);
      onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Import impossible.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" role="presentation" onClick={onClose}>
      <div
        className="modal wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="catalogue-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="catalogue-title">Charger le catalogue de départ</h3>
        <p className="catalogue-note">
          Prix indicatifs, à ajuster selon votre magasin. Cette liste ne met rien en stock et ne donne pas de prix d'achat : vous les saisirez au réapprovisionnement. Les codes-barres restent vides, à scanner plus tard.
        </p>
        {rows === undefined ? (
          <p>Chargement…</p>
        ) : (
          <>
            <label className="catalogue-row">
              <input
                type="checkbox"
                checked={allOn}
                disabled={!importable.length}
                onChange={() => setPicked(allOn ? new Set() : new Set(importable.map((article) => article.key)))}
              />
              <span>
                <strong>Tout cocher</strong>
                <small>{importable.length} article{importable.length > 1 ? "s" : ""} disponible{importable.length > 1 ? "s" : ""}</small>
              </span>
            </label>
            <div className="catalogue-list">
              {STARTER_CATALOGUE.map((article) => {
                const present = blocked.has(normalizeName(article.name));
                const base = article.units.find((unit) => unit.factor === 1) ?? article.units[0];
                return (
                  <label key={article.key} className="catalogue-row">
                    <input
                      type="checkbox"
                      checked={!present && selected.has(article.key)}
                      disabled={present}
                      onChange={() => toggle(article.key)}
                    />
                    <span>
                      <strong>{article.name}</strong>
                      <small>
                        {article.category}
                        {" · "}
                        {article.units.map((unit) => `${unit.name}${unit.factor === 1 ? "" : ` ×${unit.factor}`} ${formatFcfa(unit.salePrice)}`).join(" · ")}
                        {present ? " · Déjà au catalogue" : ` · seuil ${article.lowStockThreshold} ${base.name}`}
                      </small>
                    </span>
                  </label>
                );
              })}
            </div>
          </>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="primary" disabled={busy || !rows || chosen === 0} onClick={() => void confirm()}>
            Importer {chosen} article{chosen > 1 ? "s" : ""}
          </button>
          <button type="button" onClick={onClose}>Annuler</button>
        </div>
      </div>
    </div>
  );
}

export function CsvImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const rows = useLiveQuery(() => db.products.toArray(), []);
  const [source, setSource] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const preview = source && rows
    ? parseProductCsv(source, {
        existingNames: rows.map((product) => product.name),
        existingBarcodes: rows.filter((product) => product.barcode && !product.archived).map((product) => ({ barcode: product.barcode, name: product.name })),
        now: new Date().toISOString(),
        createId: () => "apercu",
      })
    : null;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
    setError(null);
    setSource(await file.text());
  }

  async function confirm() {
    if (!source || !rows) return;
    setBusy(true);
    setError(null);
    try {
      const plan = parseProductCsv(source, {
        existingNames: rows.map((product) => product.name),
        existingBarcodes: rows.filter((product) => product.barcode && !product.archived).map((product) => ({ barcode: product.barcode, name: product.name })),
        now: new Date().toISOString(),
        createId,
      });
      if (!plan.products.length) {
        setError(plan.errors[0] ?? "Aucun produit à importer.");
        setBusy(false);
        return;
      }
      await saveProducts(plan.products);
      onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Import impossible.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" role="presentation" onClick={onClose}>
      <div
        className="modal wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="csv-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="csv-title">Importer un CSV</h3>
        <p className="lede">
          Colonnes : nom, catégorie, code-barres, seuil, unité, facteur, prix. Plusieurs lignes du même nom deviennent les unités d'un seul produit. Le séparateur peut être un point-virgule ou une virgule.
        </p>
        <div className="actions" style={{ margin: "12px 0" }}>
          <label className="primary" style={{ display: "inline-flex", alignItems: "center" }}>
            Choisir un fichier
            <input
              className="sr-only"
              type="file"
              accept=".csv,text/csv,text/plain"
              aria-label="Fichier CSV"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
          </label>
          <button type="button" onClick={() => downloadTextFile("modele-produits.csv", productCsvTemplate())}>
            Télécharger le modèle
          </button>
        </div>
        {fileName && <p className="muted">{fileName}</p>}
        {preview && (
          <div className="catalogue-note">
            <p>{preview.products.length} produit{preview.products.length > 1 ? "s" : ""} prêt{preview.products.length > 1 ? "s" : ""}.</p>
            {preview.skipped.length > 0 && <p>Déjà au catalogue : {preview.skipped.join(", ")}.</p>}
            {preview.errors.length > 0 && (
              <ul>
                {preview.errors.map((message) => <li key={message}>{message}</li>)}
              </ul>
            )}
          </div>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="primary" disabled={busy || !preview || preview.products.length === 0} onClick={() => void confirm()}>
            Importer {preview?.products.length ?? 0} produit{(preview?.products.length ?? 0) > 1 ? "s" : ""}
          </button>
          <button type="button" onClick={onClose}>Annuler</button>
        </div>
      </div>
    </div>
  );
}
