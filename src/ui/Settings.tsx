import { useEffect, useState } from "react";
import type { Settings } from "../domain/types";
import { db } from "../db/db";
import { saveSeller, saveSettings } from "../db/repository";
import { verifyPin } from "../domain/pin";
import { validatePin } from "../domain/validate";
import { getServerUrl, setServerUrl } from "../sync/config";
import { Mark } from "./icons";
import { useSession } from "./session";
import { useSync } from "./sync-context";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

/** Shrinks the picked image to a small square so it stays light to sync. */
function toLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = 192;
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      URL.revokeObjectURL(url);
      if (!ctx) {
        reject(new Error("Image illisible."));
        return;
      }
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      resolve(canvas.toDataURL("image/webp", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Choisissez une image (PNG, JPG ou WebP)."));
    };
    img.src = url;
  });
}

export function SettingsPage() {
  const { seller, settings, lock } = useSession();
  const sync = useSync();
  const [storeName, setStoreName] = useState(settings?.storeName ?? "");
  const [days, setDays] = useState(String(settings?.expiryAlertDays ?? 7));
  const [server, setServer] = useState(getServerUrl());
  const [message, setMessage] = useState<string | null>(null);
  const [name, setName] = useState(seller.name);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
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
    setServerUrl(server);
    setMessage("Réglages enregistrés.");
  }

  async function saveOwnProfile(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setProfileMessage("Indiquez votre nom.");
      return;
    }
    let pin = seller.pin;
    if (newPin || currentPin) {
      if (!(await verifyPin(currentPin, seller.pin))) {
        setProfileMessage("Le code actuel est incorrect.");
        return;
      }
      const pinError = validatePin(newPin);
      if (pinError) {
        setProfileMessage(pinError);
        return;
      }
      pin = newPin;
    }
    try {
      await saveSeller({ ...seller, name: name.trim(), pin, updatedAt: new Date().toISOString() });
      setCurrentPin("");
      setNewPin("");
      setProfileMessage("Profil enregistré.");
    } catch (caught) {
      setProfileMessage(caught instanceof Error ? caught.message : "Enregistrement impossible.");
    }
  }

  async function pickLogo(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const logo = await toLogo(file);
      await persist({ ...settings!, logo, updatedAt: new Date().toISOString() });
      setMessage("Logo enregistré.");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Logo impossible à enregistrer.");
    }
  }

  async function removeLogo() {
    const { logo: _logo, ...rest } = settings!;
    await persist({ ...rest, updatedAt: new Date().toISOString() });
    setMessage("Logo retiré.");
  }

  async function toggleCredit() {
    await persist({ ...settings!, creditEnabled: !settings!.creditEnabled, updatedAt: new Date().toISOString() });
  }

  async function resetDevice() {
    if (!window.confirm("Effacer les données de cet appareil ? La base du serveur, s'il y en a un, n'est pas modifiée.")) return;
    lock();
    await db.delete();
    setServerUrl("");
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
      <form className="card" style={{ marginBottom: 12 }} onSubmit={(event) => void saveOwnProfile(event)}>
        <h3>Mon profil</h3>
        <label className="field"><span>Votre nom</span><input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></label>
        <label className="field">
          <span>Code actuel</span>
          <input value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="off" placeholder="Pour changer de code" />
        </label>
        <label className="field">
          <span>Nouveau code</span>
          <input value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="new-password" placeholder="4 chiffres" />
        </label>
        {profileMessage && <p className="ok-note">{profileMessage}</p>}
        <div className="actions"><button className="primary green" type="submit">Enregistrer mon profil</button></div>
      </form>
      <section className="card" style={{ marginBottom: 12 }}>
        <h3>Logo de la boutique</h3>
        <div style={{ display: "flex", gap: 14, alignItems: "center", margin: "10px 0" }}>
          <Mark logo={settings.logo} />
          <p className="lede" style={{ margin: 0 }}>Une image carrée de préférence. Elle s'affiche sur l'écran de connexion et dans le menu.</p>
        </div>
        <div className="actions">
          <label className="primary" style={{ cursor: "pointer" }}>
            Choisir une image
            <input type="file" accept="image/*" hidden onChange={(event) => void pickLogo(event)} />
          </label>
          {settings.logo && <button type="button" className="ghost" onClick={() => void removeLogo()}>Retirer le logo</button>}
        </div>
      </section>
      <form className="card" onSubmit={(event) => void saveProfile(event)}>
        <label className="field"><span>Nom de la supérette</span><input value={storeName} onChange={(event) => setStoreName(event.target.value)} /></label>
        <label className="field"><span>Alerte de péremption (jours)</span><input value={days} onChange={(event) => setDays(event.target.value)} inputMode="numeric" /></label>
        <label className="field">
          <span>Adresse du serveur</span>
          <input value={server} onChange={(event) => setServer(event.target.value)} placeholder="https://…/sync/…" inputMode="url" />
        </label>
        <p className="lede">Laissez vide pour travailler seulement sur cet appareil. Les ventes ne sont pas perdues : elles partent dès que le réseau revient.</p>
        {message && <p className="ok-note">{message}</p>}
        <div className="actions">
          <button className="primary green" type="submit">Enregistrer</button>
          <button type="button" className="primary" onClick={() => { setServerUrl(server); void sync.sync(true); }}>Synchroniser maintenant</button>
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
