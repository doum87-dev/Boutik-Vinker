import { useEffect, useRef, useState } from "react";
import { buildDemoOperations } from "../domain/demo";
import { createId } from "../domain/id";
import type { Seller, Settings } from "../domain/types";
import { isWeakPin, PIN_LENGTH } from "../domain/pin";
import { validatePin } from "../domain/validate";
import { RestoreBackup } from "./RestoreBackup";
import { importOperations, saveSeller, saveSettings } from "../db/repository";
import { deviceLabel, disconnect, getDeviceKey, getDeviceRole, getShopName, setSellerHint, setShopName, getPendingInvite, getServerUrl, normalizeServerUrl, parseInviteLink, setDeviceKey, setDeviceRole, setPendingInvite, setServerUrl } from "../sync/config";
import { createHttpBackend, enroll } from "../sync/http";
import { syncWithBackend } from "../sync/engine";
import { enrollPendingInvite } from "../sync/enrollment";
import { needsInstallFirst, pendingInviteLink, skipInstallFirst } from "../sync/installFirst";
import { db } from "../db/db";
import { Mark } from "./icons";

/** Swaps the invitation code for this device's key (if needed), then pulls the shop. */
async function joinShop(serverUrl: string, code: string): Promise<string> {
  const url = normalizeServerUrl(serverUrl);
  if (!url) throw new Error("Collez l'adresse du serveur.");
  let shopName = "";
  if (code.trim()) {
    const enrolled = await enroll(url, code, deviceLabel());
    setServerUrl(url);
    setDeviceKey(enrolled.key);
    setDeviceRole(enrolled.role);
    setPendingInvite("");
    shopName = enrolled.shopName ?? "";
    setShopName(shopName);
    await db.meta.delete("cursor"); // a new key: pull the whole journal again
  } else if (!getDeviceKey()) {
    throw new Error("Entrez le code d'invitation donné par le gérant.");
  }
  await syncWithBackend(createHttpBackend(url, getDeviceKey()));
  return shopName;
}

export function Onboarding({ onEnter }: { onEnter: (sellerId: string) => void }) {
  const [storeName, setStoreName] = useState("");
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A brand-new shop (created by the server operator): its first owner sets it up here.
  const [newShop, setNewShop] = useState(false);
  // iPhone: the installed app does not share Safari's storage, so install before joining.
  const [installFirst, setInstallFirst] = useState(needsInstallFirst);
  const [copiedLink, setCopiedLink] = useState(false);
  // Opened from an invitation link: this device joins the existing shop, it cannot create one.
  const [joinOnly] = useState(() => Boolean(getServerUrl()));
  const [joinOpen, setJoinOpen] = useState(joinOnly);
  const started = useRef(false);
  const mismatch = confirm.length === PIN_LENGTH && pin !== confirm;
  const canCreate = Boolean(storeName.trim() && name.trim() && /^\d+$/.test(pin) && pin.length === PIN_LENGTH && pin === confirm) && !busy;

  async function runJoin(serverUrl: string, joinCode: string) {
    setBusy(true);
    setError(null);
    try {
      const shopName = (await joinShop(serverUrl, joinCode)) || getShopName();
      if (getDeviceRole() === "owner") {
        if (shopName) setStoreName(shopName);
        setNewShop(true);
      } else {
        setError("Aucune boutique trouvée sur ce serveur. Demandez une nouvelle invitation au gérant.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Connexion impossible.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!joinOnly || installFirst || started.current) return;
    started.current = true;
    const invite = getPendingInvite();
    if (invite || getDeviceKey()) void runJoin(getServerUrl(), invite);
    else setError("Ce lien d'invitation a expiré ou a déjà été utilisé. Demandez un nouveau lien au gérant, puis collez-le ci-dessous.");
  }, [joinOnly, installFirst]);

  async function createStore(event: React.FormEvent) {
    event.preventDefault();
    const pinError = validatePin(pin);
    if (!storeName.trim()) {
      setError("Indiquez le nom de la boutique.");
      return;
    }
    if (!name.trim()) {
      setError("Indiquez votre nom.");
      return;
    }
    if (!pinError && isWeakPin(pin)) {
      setError("Ce code est trop simple. Choisissez-en un autre.");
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
      void navigator.storage?.persist?.().catch(() => false);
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

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(pendingInviteLink());
      setCopiedLink(true);
    } catch {
      setError("Copie impossible. Rouvrez le lien depuis votre messagerie une fois l'application installée.");
    }
  }

  async function continueInBrowser() {
    skipInstallFirst();
    window.history.replaceState(null, "", window.location.pathname + window.location.hash.split("?")[0]);
    await enrollPendingInvite().catch(() => undefined);
    setInstallFirst(false);
  }

  async function pasteAndJoin() {
    try {
      const text = await navigator.clipboard.readText();
      setLink(text);
      joinFromLink(text);
    } catch {
      setError("Collage impossible : collez le lien dans le champ, puis touchez Rejoindre.");
    }
  }

  function join(event: React.FormEvent) {
    event.preventDefault();
    joinFromLink(link);
  }

  function joinFromLink(text: string) {
    const parsed = parseInviteLink(text);
    if (!parsed.server || !parsed.code) {
      setError("Ce lien n'est pas valide. Collez le lien complet reçu du gérant.");
      return;
    }
    if (parsed.server !== getServerUrl()) disconnect();
    setServerUrl(parsed.server);
    setSellerHint(parsed.seller);
    void runJoin(parsed.server, parsed.code);
  }

  const joinForm = (
    <form onSubmit={join} style={{ marginTop: 8 }}>
      <label className="field">
        <span>Lien d'invitation</span>
        <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Collez le lien reçu du gérant" inputMode="url" autoCapitalize="none" autoComplete="off" />
      </label>
      <div className="actions">
        <button className="primary" type="submit" disabled={busy || !link.trim()}>Rejoindre</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => void pasteAndJoin()}>Coller et rejoindre</button>
      </div>
    </form>
  );

  if (installFirst) {
    return (
      <main className="gate">
        <div className="gate-card">
          <Mark />
          <h1>Installez l'application</h1>
          <p className="lede">Une seule étape : touchez Partager, puis « Sur l'écran d'accueil ». Ouvrez ensuite Boutik-Vinker depuis son icône : vous serez connecté automatiquement.</p>
          {error && <p className="alert" role="alert">{error}</p>}
          <details style={{ marginTop: 10 }}>
            <summary className="lede">L'icône ne vous connecte pas ?</summary>
            <p className="lede">Copiez le lien, ouvrez l'icône, touchez « Rejoindre une boutique » puis « Coller et rejoindre ».</p>
            <button type="button" className="ghost" onClick={() => void copyInvite()}>{copiedLink ? "Lien copié" : "Copier le lien d'invitation"}</button>
          </details>
          <div className="actions" style={{ marginTop: 10 }}>
            <button type="button" className="text-btn" onClick={() => void continueInBrowser()}>Continuer sans installer, dans Safari</button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="gate">
      <div className="gate-card">
        <Mark />
        <h1>Boutik-Vinker</h1>
        {newShop && <p className="lede" style={{ marginTop: 14 }}>{storeName ? `Bienvenue chez « ${storeName} ».` : "Bienvenue."} Créez votre compte gérant pour commencer.</p>}
        {(!joinOnly || newShop) && (
          <form onSubmit={(event) => void createStore(event)} style={{ marginTop: 18 }}>
            {/* A shop created by the administrator keeps its name: the invited owner only creates their account. */}
            {!(newShop && storeName) && (
              <label className="field">
                <span>Nom de la boutique</span>
                <input value={storeName} onChange={(event) => setStoreName(event.target.value)} placeholder="Ex. Supérette Akwaba" autoComplete="organization" autoFocus required />
              </label>
            )}
            <label className="field">
              <span>Votre nom</span>
              <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" placeholder="Gérant" enterKeyHint="next" required />
            </label>
            <label className="field">
              <span>Code PIN</span>
              <input type="password" maxLength={PIN_LENGTH} enterKeyHint="next" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))} inputMode="numeric" autoComplete="new-password" placeholder={`${PIN_LENGTH} chiffres`} required />
            </label>
            <label className="field">
              <span>Confirmer le code</span>
              <input type="password" maxLength={PIN_LENGTH} enterKeyHint="done" aria-invalid={mismatch} value={confirm} onChange={(event) => setConfirm(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))} inputMode="numeric" autoComplete="new-password" required />
              {mismatch && <small style={{ color: "var(--danger)" }}>Les codes ne correspondent pas.</small>}
            </label>
            {error && <p className="alert" role="alert">{error}</p>}
            <button className="primary" type="submit" disabled={!canCreate} style={{ width: "100%" }}>{busy ? "Création…" : newShop ? "Créer mon compte gérant" : "Créer la boutique"}</button>
          </form>
        )}
        {!joinOnly && (
          <div className="actions" style={{ marginTop: 14 }}>
            <button type="button" className="text-btn" disabled={busy} onClick={() => void loadDemo()}>Essayer avec un exemple</button>
            <button type="button" className="text-btn" onClick={() => setJoinOpen((open) => !open)}>Rejoindre une boutique</button>
          </div>
        )}
        {!joinOnly && (
          <div style={{ marginTop: 10 }}>
            <RestoreBackup label="Restaurer une sauvegarde" />
            <p className="muted" style={{ fontSize: 11, marginTop: 4 }}>Nouvel appareil, ancien perdu ou vidé : reprenez votre boutique depuis un fichier de sauvegarde.</p>
          </div>
        )}
        {joinOnly && !newShop && (
          <>
            <p className="lede" style={{ marginTop: 14 }}>{busy ? "Connexion à votre boutique…" : "Cet appareil rejoint une boutique existante."}</p>
            {error && <p className="alert" role="alert">{error}</p>}
          </>
        )}
        {joinOpen && !newShop && (!joinOnly || error) && joinForm}
        <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>Version {__APP_BUILD__}</p>
        {!joinOnly && <p className="lede" style={{ marginTop: 16 }}>L'exemple ouvre la Supérette Akwaba. Gérante Awa Koné, code 482915. Vendeur Kouamé Yao, code 736204.</p>}
      </div>
    </main>
  );
}
