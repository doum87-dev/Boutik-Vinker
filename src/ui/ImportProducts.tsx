import { useMemo, useState } from "react";
import { can } from "../domain/permissions";
import { FORBIDDEN_TEXT } from "./permissions";
import { Link, useNavigate } from "react-router-dom";
import { abidjanDateISO } from "../domain/dates";
import { buildImportOperations, planImport, templateCsv, type ImportPlan } from "../domain/importProducts";
import { formatFcfa } from "../domain/money";
import { readTableFile } from "../domain/tabular";
import { CATEGORIES } from "../domain/types";
import { formatQty } from "../domain/units";
import { commitOperations } from "../db/repository";
import { getDeviceId } from "../sync/config";
import { useProducts } from "./hooks";
import { useSession } from "./session";

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([templateCsv()], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "modele-produits.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export function ImportProductsPage() {
  const { seller } = useSession();
  const products = useProducts();
  const navigate = useNavigate();
  const [fileName, setFileName] = useState("");
  const [table, setTable] = useState<string[][] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"all" | "problems">("problems");

  const plan: ImportPlan | null = useMemo(() => (table && products ? planImport(table, products) : null), [table, products]);

  if (seller.role !== "owner") return <p>Réservé au gérant.</p>;
  if (!can(seller, "products")) return <p>{FORBIDDEN_TEXT}</p>;

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setTable(null);
    setFileName(file.name);
    if (file.size > 5 * 1024 * 1024) {
      setError("Fichier trop gros (5 Mo maximum).");
      return;
    }
    try {
      const read = await readTableFile(file);
      if (read.length > 5001) throw new Error("Trop de lignes : 5 000 produits maximum par fichier.");
      setTable(read);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Lecture du fichier impossible.");
    }
  }

  const importable = plan ? plan.counts.ok + (includeDuplicates ? plan.counts.duplicate : 0) : 0;

  async function confirm() {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const ops = buildImportOperations(plan.rows, { sellerId: seller.id, sellerName: seller.name, deviceId: getDeviceId(), businessDate: abidjanDateISO() }, includeDuplicates);
      await commitOperations(ops);
      navigate("/produits");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Import impossible.");
      setBusy(false);
    }
  }

  const shown = plan?.rows.filter((row) => filter === "all" || row.status !== "ok" || row.warnings.length > 0) ?? [];

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Importer des produits</h2>
        </div>
        <Link to="/produits">Retour aux produits</Link>
      </div>

      <section className="card" style={{ marginBottom: 12 }}>
        <h3>1. Préparez le fichier</h3>
        <p className="muted">Colonnes : Nom, Catégorie, Prix de vente, Unité, Seuil d'alerte, Code-barres, Quantité initiale, Prix d'achat. Seuls le nom et le prix de vente sont obligatoires.</p>
        <p className="muted">Catégories acceptées : {CATEGORIES.join(", ")}.</p>
        <div className="actions" style={{ marginTop: 8 }}>
          <button type="button" className="ghost" onClick={downloadTemplate}>Télécharger le modèle</button>
        </div>
      </section>

      <section className="card" style={{ marginBottom: 12 }}>
        <h3>2. Choisissez le fichier (.csv ou .xlsx)</h3>
        <label className="primary" style={{ display: "inline-flex", alignItems: "center", cursor: "pointer", marginTop: 4 }}>
          Choisir un fichier
          <input className="sr-only" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void pick(event)} />
        </label>
        {fileName && <span className="muted" style={{ marginLeft: 10 }}>{fileName}</span>}
        {error && <p className="alert" role="alert" style={{ marginTop: 10 }}>{error}</p>}
      </section>

      {plan && plan.missingColumns.length > 0 && (
        <p className="alert" role="alert">Colonne obligatoire introuvable : {plan.missingColumns.join(", ")}. Vérifiez la première ligne du fichier.</p>
      )}

      {plan && plan.missingColumns.length === 0 && (
        <section className="card" aria-live="polite">
          <h3>3. Vérifiez et validez</h3>
          <div className="actions" style={{ marginBottom: 8 }}>
            <span className="badge ok">{plan.counts.ok} prêts</span>
            <span className="badge warn">{plan.counts.duplicate} doublons</span>
            <span className="badge danger">{plan.counts.error} erreurs</span>
            <span className="badge">{plan.counts.withStock} avec stock</span>
          </div>
          <div className="actions" style={{ marginBottom: 8 }}>
            <button type="button" className={filter === "problems" ? "chip on" : "chip"} onClick={() => setFilter("problems")}>À vérifier</button>
            <button type="button" className={filter === "all" ? "chip on" : "chip"} onClick={() => setFilter("all")}>Toutes les lignes</button>
          </div>
          {plan.counts.duplicate > 0 && (
            <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "8px 0" }}>
              <input type="checkbox" checked={includeDuplicates} onChange={(event) => setIncludeDuplicates(event.target.checked)} />
              Importer aussi les doublons ({plan.counts.duplicate})
            </label>
          )}
          {shown.length === 0 && <p className="muted">Aucun problème détecté.</p>}
          {shown.map((row) => (
            <div key={row.line} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
              <div>
                <strong>Ligne {row.line} · {row.label}</strong>
                {row.draft && (
                  <div className="muted">
                    {row.draft.category} · {formatFcfa(row.draft.salePrice)} / {row.draft.unit}
                    {row.draft.quantity ? ` · stock ${formatQty(row.draft.quantity)}` : ""}
                  </div>
                )}
                {row.status === "duplicate" && <div className="muted">Même nom que « {row.duplicateOf} »</div>}
                {row.errors.map((message) => <div key={message} style={{ color: "var(--danger)" }}>{message}</div>)}
                {row.warnings.map((message) => <div key={message} className="muted">{message}</div>)}
              </div>
              <span className={row.status === "ok" ? "badge ok" : row.status === "duplicate" ? "badge warn" : "badge danger"}>
                {row.status === "ok" ? "Prêt" : row.status === "duplicate" ? "Doublon" : "Erreur"}
              </span>
            </div>
          ))}
          <div className="actions" style={{ marginTop: 12 }}>
            <button type="button" className="primary" disabled={busy || importable === 0} onClick={() => void confirm()}>
              {busy ? "Import…" : `Importer ${importable} produit${importable > 1 ? "s" : ""}`}
            </button>
          </div>
          {plan.counts.error > 0 && <p className="muted" style={{ marginTop: 8 }}>Les lignes en erreur sont ignorées. Corrigez-les dans le fichier et importez-le de nouveau : les produits déjà importés ne seront pas doublés.</p>}
        </section>
      )}
    </div>
  );
}
