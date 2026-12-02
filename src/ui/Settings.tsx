import { useEffect, useState } from "react";
import { can } from "../domain/permissions";
import { FORBIDDEN_TEXT } from "./permissions";
import type { Settings } from "../domain/types";
import { db } from "../db/db";
import { saveSeller, saveSettings } from "../db/repository";
import { verifyPin } from "../domain/pin";
import { isWeakPin, PIN_LENGTH } from "../domain/pin";
import { BackupSection } from "./BackupSection";
import { validatePin } from "../domain/validate";
import { backupAgeLabel } from "../domain/backup";
import { getLastBackup } from "../sync/backupState";
import { disconnect, isConnected, setServerUrl } from "../sync/config";
import { Devices } from "./Devices";
import { CategoryThresholds } from "./CategoryThresholds";
import { OfflineStatus } from "./OfflineStatus";
import { Mark } from "./icons";
import { useSession } from "./session";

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
      // The whole picture is kept (no cropping): it is fitted in the square and centred.
      const scale = Math.min(size / img.width, size / img.height);
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      URL.revokeObjectURL(url);
      if (!ctx) {
        reject(new Error("Image illisible."));
        return;
      }
      ctx.drawImage(img, 0, 0, img.width, img.height, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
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
  const [storeName, setStoreName] = useState(settings?.storeName ?? "");
  const [days, setDays] = useState(String(settings?.expiryAlertDays ?? 7));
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
  if (!can(seller, "settings")) return <p>{FORBIDDEN_TEXT}</p>;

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
      if (isWeakPin(newPin)) {
        setProfileMessage("Ce code est trop simple. Choisissez-en un autre.");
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
    // Without a server this device holds the only copy: say so, and when it was last saved, before wiping it.
    const warning = isConnected()
      ? "Effacer les données de cet appareil ? La base du serveur n'est pas modifiée. Les opérations pas encore envoyées seront perdues."
      : `Effacer les données de cet appareil ? Sans serveur, c'est la SEULE copie de votre boutique : tout sera perdu. Dernière sauvegarde : ${backupAgeLabel(Date.now(), getLastBackup())}. Annulez et sauvegardez d'abord si besoin.`;
    if (!window.confirm(warning)) return;
    lock();
    await db.delete();
    disconnect();
    setServerUrl("");
    window.location.reload();
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Réglages</h2>
        </div>
      </div>
      <form className="card" style={{ marginBottom: 12 }} onSubmit={(event) => void saveOwnProfile(event)}>
        <h3>Mon profil</h3>
        <label className="field"><span>Votre nom</span><input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></label>
        <label className="field">
          <span>Code actuel</span>
          <input value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))} inputMode="numeric" autoComplete="off" placeholder="Pour changer de code" />
        </label>
        <label className="field">
          <span>Nouveau code</span>
          <input value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))} inputMode="numeric" autoComplete="new-password" placeholder={`${PIN_LENGTH} chiffres`} />
        </label>
        {profileMessage && <p className="ok-note">{profileMessage}</p>}
        <div className="actions"><button className="primary green" type="submit">Enregistrer mon profil</button></div>
      </form>
      <section className="card" style={{ marginBottom: 12 }}>
        <h3>Logo de la boutique</h3>
        <div style={{ display: "flex", gap: 14, alignItems: "center", margin: "10px 0" }}>
          <Mark logo={settings.logo} />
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
        {message && <p className="ok-note">{message}</p>}
        <div className="actions">
          <button className="primary green" type="submit">Enregistrer</button>
        </div>
      </form>
      <CategoryThresholds settings={settings} />
      <Devices />
      <section className="card" style={{ marginTop: 12 }}>
        <h3>Crédit client</h3>
        <button type="button" className="primary" onClick={() => void toggleCredit()}>{settings.creditEnabled ? "Désactiver le crédit" : "Activer le crédit"}</button>
      </section>
      <section className="card" style={{ marginTop: 12 }}>
        <h3>Installer sur le téléphone</h3>
        <OfflineStatus />
        {install && <button type="button" className="primary" onClick={() => void install.prompt()}>Installer l'application</button>}
      </section>
      <BackupSection />
      <section className="card" style={{ marginTop: 12 }}>
        <h3>Cet appareil</h3>
        <button type="button" className="danger-btn" onClick={() => void resetDevice()}>Effacer les données de cet appareil</button>
      </section>
    </div>
  );
}
