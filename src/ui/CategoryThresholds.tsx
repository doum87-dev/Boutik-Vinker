import { useState } from "react";
import { DEFAULT_LOW_STOCK } from "../domain/stock";
import { CATEGORIES, type Settings } from "../domain/types";
import { formatQty } from "../domain/units";
import { saveSettings } from "../db/repository";

/** Default alert threshold per category. A product that sets its own threshold keeps it. */
export function CategoryThresholds({ settings }: { settings: Settings }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(CATEGORIES.map((category) => [category, settings.categoryThresholds?.[category] !== undefined ? String(settings.categoryThresholds[category]) : ""])),
  );
  const [message, setMessage] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const next: Record<string, number> = {};
    for (const category of CATEGORIES) {
      const text = (values[category] ?? "").trim().replace(",", ".");
      if (text === "") continue;
      const value = Number(text);
      if (!Number.isFinite(value) || value < 0) {
        setMessage(`Seuil invalide pour « ${category} ».`);
        return;
      }
      next[category] = value;
    }
    await saveSettings({ ...settings, categoryThresholds: next, updatedAt: new Date().toISOString() });
    setMessage("Seuils enregistrés.");
  }

  return (
    <form className="card" style={{ marginTop: 12 }} onSubmit={(event) => void save(event)}>
      <h3>Seuils d'alerte par catégorie</h3>
      <p className="muted">Un produit sans seuil propre suit celui de sa catégorie. Vide : {formatQty(DEFAULT_LOW_STOCK)}.</p>
      <div className="form-grid two">
        {CATEGORIES.map((category) => (
          <label key={category} className="field">
            <span>{category}</span>
            <input value={values[category] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [category]: event.target.value }))} inputMode="decimal" placeholder={String(DEFAULT_LOW_STOCK)} />
          </label>
        ))}
      </div>
      {message && <p className="ok-note" role="status">{message}</p>}
      <div className="actions"><button className="primary" type="submit">Enregistrer les seuils</button></div>
    </form>
  );
}
