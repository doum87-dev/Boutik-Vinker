import { useEffect, useState } from "react";
import { backupAgeLabel } from "../domain/backup";
import { getLastBackup } from "../sync/backupState";
import { outcomeMessage, runBackup } from "./backup";
import { chooseBackupFolder, folderBackupSupported, forgetBackupFolder, savedFolderName } from "./fileAccess";
import { useManagerRights } from "./permissions";
import { RestoreBackup } from "./RestoreBackup";
import { useSync } from "./sync-context";

/** Settings: save now, pick a folder for the weekly save, restore a file. */
export function BackupSection() {
  const sync = useSync();
  const manager = useManagerRights();
  const [last, setLast] = useState(getLastBackup);
  const [folder, setFolder] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void savedFolderName().then(setFolder);
  }, []);

  async function saveNow() {
    setBusy(true);
    try {
      setMessage(outcomeMessage(await runBackup(true)));
      setLast(getLastBackup());
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "La sauvegarde a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function pickFolder() {
    const name = await chooseBackupFolder();
    if (!name) return;
    setFolder(name);
    await saveNow(); // writes a first file right away: proves the folder works
  }

  return (
    <section className="card" id="sauvegarde" style={{ marginTop: 12 }} aria-label="Sauvegarde et restauration">
      <h3>Sauvegarde et restauration</h3>
      <p>Dernière sauvegarde : <strong>{backupAgeLabel(Date.now(), last)}</strong>.</p>
      {sync.configured ? (
        <p className="muted">Cet appareil est connecté au serveur, qui garde une copie de la boutique et la sauvegarde chaque jour. Une sauvegarde sur fichier reste possible.</p>
      ) : (
        <p className="alert" role="note">
          Sans serveur, vos données ne sont que sur cet appareil. S'il est perdu, cassé ou vidé, tout est perdu avec lui. Sauvegardez chaque semaine, ou connectez cet appareil à un serveur (le gérant crée une invitation).
        </p>
      )}
      <div className="actions" style={{ marginTop: 8 }}>
        <button type="button" className="primary" disabled={busy} onClick={() => void saveNow()}>{busy ? "Sauvegarde…" : "Sauvegarder maintenant"}</button>
        {folderBackupSupported() && <button type="button" className="ghost" onClick={() => void pickFolder()}>{folder ? "Changer de dossier" : "Choisir un dossier de sauvegarde"}</button>}
        {folder && <button type="button" className="text-btn" onClick={() => void forgetBackupFolder().then(() => setFolder(null))}>Oublier le dossier</button>}
      </div>
      {folder && <p className="muted" style={{ marginTop: 6 }}>Dossier : « {folder} ». Chaque semaine, la sauvegarde y est écrite toute seule tant que le navigateur garde l'autorisation ; sinon un clic suffit. Choisissez un dossier synchronisé (Drive, OneDrive…) ou une clé USB.</p>}
      {!folder && folderBackupSupported() && <p className="muted" style={{ marginTop: 6 }}>Avec un dossier choisi une fois, la sauvegarde hebdomadaire s'écrit toute seule. Sinon un fichier est téléchargé et il faut le ranger vous-même.</p>}
      {message && <p className="ok-note" role="status" style={{ marginTop: 8 }}>{message}</p>}
      {manager && (
        <div style={{ marginTop: 12 }}>
          <RestoreBackup />
        </div>
      )}
      <p className="muted" style={{ marginTop: 8 }}>Le fichier contient toutes vos données (ventes, prix d'achat, vendeurs avec leurs codes protégés) : gardez-le en lieu sûr, ne le partagez pas.</p>
    </section>
  );
}
