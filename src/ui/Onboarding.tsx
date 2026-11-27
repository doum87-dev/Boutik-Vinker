import { useEffect, useRef, useState } from "react";
import { buildDemoOperations } from "../domain/demo";
import { createId } from "../domain/id";
import type { Seller, Settings } from "../domain/types";
import { validatePin } from "../domain/validate";
import { importOperations, saveSeller, saveSettings } from "../db/repository";
import { deviceLabel, disconnect, getDeviceKey, getPendingInvite, getServerUrl, normalizeServerUrl, setDeviceKey, setDeviceRole, setPendingInvite, setServerUrl } from "../sync/config";
import { createHttpBackend, enroll } from "../sync/http";
import { syncWithBackend } from "../sync/engine";
import { Mark } from "./icons";

/** Swaps the invitation code for this device's key (if needed), then pulls the shop. */
async function joinShop(serverUrl: string, code: string): Promise<void> {
  const url = normalizeServerUrl(serverUrl);
  if (!url) throw new Error("Collez l'adresse du serveur.");
  if (code.trim()) {
    const enrolled = await enroll(url, code, deviceLabel());
    setServerUrl(url);
    setDeviceKey(enrolled.key);
    setDeviceRole(enrolled.role);
    setPendingInvite("");
  } else if (!getDeviceKey()) {
    throw new Error("Entrez le code d'invitation donné par le gérant.");
  }
  await syncWithBackend(createHttpBackend(url, getDeviceKey()));
}

export function Onboarding({ onEnter }: { onEnter: (sellerId: string) => void }) {
  const [storeName, setStoreName] = useState("Supérette");
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [server, setServer] = useState(getServerUrl());
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Opened from an invitation link: this device joins the existing shop, it cannot create one.
  const [joinOnly] = useState(() => Boolean(getServerUrl()));
  const [joinOpen, setJoinOpen] = useState(joinOnly);
  const started = useRef(false);

  async function runJoin(serverUrl: string, joinCode: string) {
    setBusy(true);
    setError(null);
    try {
      await joinShop(serverUrl, joinCode);
      setError("Aucune boutique trouvée sur ce serveur. Demandez une nouvelle invitation au gérant.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Connexion impossible.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!joinOnly || started.current) return;
    started.current = true;
    const invite = getPendingInvite();
    if (invite || getDeviceKey()) void runJoin(getServerUrl(), invite);
  }, [joinOnly]);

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

  function join(event: React.FormEvent) {
    event.preventDefault();
    void runJoin(server, code);
  }

  function otherServer() {
    setServerUrl("");
    disconnect();
    window.location.reload();
  }

  const joinForm = (
    <form onSubmit={join} style={{ marginTop: 8 }}>
      {!joinOnly && (
        <label className="field">
          <span>Adresse du serveur</span>
          <input value={server} onChange={(event) => setServer(event.target.value)} placeholder="https://…" inputMode="url" />
        </label>
      )}
      <label className="field">
        <span>Code d'invitation</span>
        <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" />
      </label>
      <button className="primary" type="submit" disabled={busy}>Rejoindre</button>
    </form>
  );

  return (
    <main className="gate">
      <div className="gate-card">
        <Mark />
        <h1>Boutik-Vinker</h1>
        {!joinOnly && (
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
        )}
        {!joinOnly && (
          <div className="actions" style={{ marginTop: 14 }}>
            <button type="button" className="text-btn" disabled={busy} onClick={() => void loadDemo()}>Essayer avec un exemple</button>
            <button type="button" className="text-btn" onClick={() => setJoinOpen((open) => !open)}>Rejoindre une boutique</button>
          </div>
        )}
        {joinOnly && (
          <>
            <p className="lede" style={{ marginTop: 14 }}>{busy ? "Connexion à votre boutique…" : "Cet appareil rejoint une boutique existante."}</p>
            {error && <p className="alert" role="alert">{error}</p>}
          </>
        )}
        {joinOpen && joinForm}
        {joinOnly && !busy && (
          <div className="actions" style={{ marginTop: 10 }}>
            <button type="button" className="text-btn" onClick={otherServer}>Changer de serveur</button>
          </div>
        )}
        {!joinOnly && <p className="lede" style={{ marginTop: 16 }}>L'exemple ouvre la Supérette Akwaba. Gérante Awa Koné, code 1234. Vendeur Kouamé Yao, code 5678.</p>}
      </div>
    </main>
  );
}
