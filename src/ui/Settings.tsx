import { useEffect, useState } from "react";
import type { Settings } from "../domain/types";
import { db } from "../db/db";
import { saveSettings } from "../db/repository";
import { getScriptUrl, setScriptUrl } from "../sync/config";
import { useSession } from "./session";
import { useSync } from "./sync-context";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export function SettingsPage() {
  const { seller, settings, lock } = useSession();
  const sync = useSync();
  const [storeName, setStoreName] = useState(settings?.storeName ?? "");
  const [days, setDays] = useState(String(settings?.expiryAlertDays ?? 7));
  const [script, setScript] = useState(getScriptUrl());
  const [message, setMessage] = useState<string | null>(null);
  const [install, setInstall] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstall(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (seller.role !== "owner" || !settings) return <p>Les réglages sont réservés au gérant.</p>;

  async function persist(next: Settings) {
    await saveSettings(next);
  }

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    const alertDays = Number(days);
    if (!storeName.trim() || !(alertDays >= 0)) {
      setMessage("Vérifiez le nom et le délai d'alerte.");
      return;
    }
    await persist({ ...settings!, storeName: storeName.trim(), expiryAlertDays: alertDays, updatedAt: new Date().toISOString() });
    setScriptUrl(script);
    setMessage("Réglages enregistrés.");
  }

  async function toggleCredit() {
    await persist({ ...settings!, creditEnabled: !settings!.creditEnabled, updatedAt: new Date().toISOString() });
  }

  async function resetDevice() {
    if (!window.confirm("Effacer les données de cet appareil ? Le classeur Google, s'il y en a un, n'est pas modifié.")) return;
    lock();
    await db.delete();
    window.location.reload();
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Réglages</h2>
          <p className="lede">La boutique, le crédit et la synchronisation.</p>
        </div>
      </div>
      <form className="card" onSubmit={(event) => void saveProfile(event)}>
        <label className="field"><span>Nom de la supérette</span><input value={storeName} onChange={(event) => setStoreName(event.target.value)} /></label>
        <label className="field"><span>Alerte de péremption (jours)</span><input value={days} onChange={(event) => setDays(event.target.value)} inputMode="numeric" /></label>
        <label className="field">
          <span>Adresse Apps Script</span>
          <input value={script} onChange={(event) => setScript(event.target.value)} placeholder="https://script.google.com/macros/s/…/exec" inputMode="url" />
        </label>
        <p className="lede">Laissez vide pour travailler seulement sur cet appareil. Les ventes ne sont pas perdues : elles partent dès que le réseau revient.</p>
        {message && <p className="ok-note">{message}</p>}
        <div className="actions">
          <button className="primary green" type="submit">Enregistrer</button>
          <button type="button" className="primary" onClick={() => { setScriptUrl(script); void sync.sync(true); }}>Synchroniser maintenant</button>
        </div>
      </form>
      <section className="card" style={{ marginTop: 12 }}>
        <h3>Crédit client</h3>
        <p className="lede">Désactivé par défaut. Quand il est actif, un ticket peut être mis sur l'ardoise d'un client.</p>
        <button type="button" className="primary" onClick={() => void toggleCredit()}>{settings.creditEnabled ? "Désactiver le crédit" : "Activer le crédit"}</button>
      </section>
      <section className="card" style={{ marginTop: 12 }}>
        <h3>Installer sur le téléphone</h3>
        <p className="lede">Chrome ou Safari : menu du navigateur, puis « Ajouter à l'écran d'accueil ». L'icône ouvre la caisse même sans réseau.</p>
        {install && <button type="button" className="primary" onClick={() => void install.prompt()}>Installer l'application</button>}
      </section>
      <section className="card" style={{ marginTop: 12 }}>
        <h3>Cet appareil</h3>
        <button type="button" className="danger-btn" onClick={() => void resetDevice()}>Effacer les données de cet appareil</button>
      </section>
    </div>
  );
}
