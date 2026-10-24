import { useState } from "react";
import { buildDemoOperations } from "../domain/demo";
import { createId } from "../domain/id";
import type { Seller, Settings } from "../domain/types";
import { validatePin } from "../domain/validate";
import { importOperations, saveSeller, saveSettings } from "../db/repository";
import { getScriptUrl, setScriptUrl } from "../sync/config";
import { createAppsScriptBackend } from "../sync/appsScript";
import { syncWithBackend } from "../sync/engine";
import { Mark } from "./icons";

export function Onboarding({ onEnter }: { onEnter: (sellerId: string) => void }) {
  const [storeName, setStoreName] = useState("Supérette");
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [script, setScript] = useState(getScriptUrl());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joinOpen, setJoinOpen] = useState(Boolean(getScriptUrl()));

  async function createStore(event: React.FormEvent) {
    event.preventDefault();
    const pinError = validatePin(pin);
    if (!storeName.trim() || !name.trim()) {
      setError("Indiquez le nom de la supérette et le vôtre.");
      return;
    }
    if (pinError) {
      setError(pinError);
      return;
    }
    if (pin !== confirm) {
      setError("Les deux codes ne correspondent pas.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const now = new Date().toISOString();
      const settings: Settings = {
        id: "main",
        storeName: storeName.trim(),
        creditEnabled: false,
        expiryAlertDays: 7,
        updatedAt: now,
      };
      const seller: Seller = {
        id: createId(),
        name: name.trim(),
        pin,
        role: "owner",
        active: true,
        updatedAt: now,
      };
      await saveSettings(settings);
      await saveSeller(seller);
      onEnter(seller.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Impossible de créer la boutique.");
      setBusy(false);
    }
  }

  async function loadDemo() {
    setBusy(true);
    setError(null);
    try {
      await importOperations(buildDemoOperations());
      onEnter("seller-awa");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Impossible de charger l'exemple.");
      setBusy(false);
    }
  }

  async function join(event: React.FormEvent) {
    event.preventDefault();
    if (!script.trim()) {
      setError("Collez l'adresse du script Google.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setScriptUrl(script);
      await syncWithBackend(createAppsScriptBackend(script.trim()));
      setError("Synchronisation terminée. Choisissez votre nom sur l'écran suivant si la boutique contient déjà un gérant.");
      setBusy(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Synchronisation impossible.");
      setBusy(false);
    }
  }

  return (
    <main className="gate">
      <div className="gate-card">
        <Mark />
        <h1>Boutik-Vinker</h1>
        <p className="lede">La caisse et le stock de la supérette, sur le téléphone comme au comptoir. Tout reste enregistré même quand le réseau coupe.</p>
        <form onSubmit={(event) => void createStore(event)} style={{ marginTop: 18 }}>
          <label className="field">
            <span>Nom de la supérette</span>
            <input value={storeName} onChange={(event) => setStoreName(event.target.value)} required />
          </label>
          <label className="field">
            <span>Votre nom</span>
            <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" required />
          </label>
          <label className="field">
            <span>Code PIN</span>
            <input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="new-password" placeholder="4 chiffres" required />
          </label>
          <label className="field">
            <span>Confirmer le code</span>
            <input value={confirm} onChange={(event) => setConfirm(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="new-password" required />
          </label>
          {error && <p className="alert" role="alert">{error}</p>}
          <button className="primary green" type="submit" disabled={busy}>Créer la boutique</button>
        </form>
        <div className="actions" style={{ marginTop: 14 }}>
          <button type="button" className="text-btn" disabled={busy} onClick={() => void loadDemo()}>Essayer avec un exemple</button>
          <button type="button" className="text-btn" onClick={() => setJoinOpen((open) => !open)}>Rejoindre une boutique</button>
        </div>
        {joinOpen && (
          <form onSubmit={(event) => void join(event)} style={{ marginTop: 8 }}>
            <label className="field">
              <span>Adresse Apps Script</span>
              <input value={script} onChange={(event) => setScript(event.target.value)} placeholder="https://script.google.com/macros/s/…/exec" inputMode="url" />
            </label>
            <button className="primary" type="submit" disabled={busy}>Synchroniser</button>
          </form>
        )}
        <p className="lede" style={{ marginTop: 16 }}>L'exemple ouvre la Supérette Akwaba. Gérante Awa Koné, code 1234. Vendeur Kouamé Yao, code 5678.</p>
      </div>
    </main>
  );
}
