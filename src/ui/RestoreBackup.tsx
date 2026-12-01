import { useRef, useState } from "react";
import { describeBackup, parseBackup, type Backup, type BackupSummary } from "../domain/backup";
import { formatDateFr } from "../domain/dates";
import { knownOperationIds, restoreBackup } from "../db/backupStore";

/**
 * Choose a backup file, see what it holds and what would be added, then restore. Nothing is written before the
 * owner confirms; a file that is not a backup, or is damaged, is refused whole.
 */
export function RestoreBackup({ label = "Restaurer une sauvegarde", onRestored }: { label?: string; onRestored?: (added: number) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ backup: Backup; summary: BackupSummary } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setMessage(null);
    setError(null);
    setPending(null);
    if (!file) return;
    const parsed = parseBackup(await file.text());
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setPending({ backup: parsed.backup, summary: describeBackup(parsed.backup, await knownOperationIds()) });
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      const { added } = await restoreBackup(pending.backup);
      setMessage(added ? `Sauvegarde restaurée : ${added} opération${added > 1 ? "s" : ""} ajoutée${added > 1 ? "s" : ""}.` : "Rien à restaurer : cet appareil a déjà tout ce que contient ce fichier.");
      setPending(null);
      onRestored?.(added);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "La restauration a échoué. Rien n'a été modifié.");
    } finally {
      setBusy(false);
    }
  }

  const summary = pending?.summary;
  return (
    <div>
      <button type="button" className="ghost" onClick={() => input.current?.click()}>{label}</button>
      <input ref={input} type="file" accept=".json,application/json" onChange={(event) => void choose(event)} style={{ display: "none" }} aria-label="Fichier de sauvegarde" />
      {summary && pending && (
        <div className="card" role="group" aria-label="Contenu de la sauvegarde" style={{ marginTop: 8 }}>
          <p>
            Sauvegarde{pending.backup.shopName ? ` de « ${pending.backup.shopName} »` : ""}
            {summary.from && summary.to ? `, du ${formatDateFr(summary.from.slice(0, 10))} au ${formatDateFr(summary.to.slice(0, 10))}` : ""} : {summary.total} opération{summary.total > 1 ? "s" : ""}, dont {summary.sales} vente{summary.sales > 1 ? "s" : ""} et {summary.products} produit{summary.products > 1 ? "s" : ""}.
          </p>
          <p className="muted">{summary.fresh === 0 ? "Cet appareil a déjà tout : rien ne sera ajouté." : `${summary.fresh} sont nouvelles pour cet appareil et seront ajoutées. Ce qui est déjà ici n'est ni modifié ni supprimé.`}</p>
          <div className="actions" style={{ marginTop: 8 }}>
            <button type="button" className="primary" disabled={busy || summary.fresh === 0} onClick={() => void confirm()}>{busy ? "Restauration…" : "Restaurer"}</button>
            <button type="button" className="text-btn" onClick={() => setPending(null)}>Annuler</button>
          </div>
        </div>
      )}
      {error && <p className="alert" role="alert" style={{ marginTop: 8 }}>{error}</p>}
      {message && <p className="ok-note" role="status" style={{ marginTop: 8 }}>{message}</p>}
    </div>
  );
}
