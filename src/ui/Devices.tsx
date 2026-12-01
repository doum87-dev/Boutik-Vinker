import { useCallback, useEffect, useState } from "react";
import { saveSeller } from "../db/repository";
import { createId } from "../domain/id";
import { PIN_LENGTH } from "../domain/pin";
import { validatePin } from "../domain/validate";
import { formatDateTimeFr } from "../domain/dates";
import { deviceLabel, disconnect, getDeviceKey, getDeviceRole, getServerUrl, isConnected, parseInviteLink, setDeviceKey, setDeviceRole, setServerUrl, type DeviceRole } from "../sync/config";
import { buildInviteLink, LOCAL_LINK_WARNING } from "../sync/inviteLink";
import { createInvite, enroll, listDevices, revokeDevice, type DeviceInfo } from "../sync/http";
import { useSync } from "./sync-context";


function roleLabel(role: DeviceRole | null): string {
  return role === "owner" ? "appareil gérant" : role === "till" ? "caisse" : "appareil";
}

/** Connection of this device to the shop server, plus invitations and the device list for owners. */
export function Devices() {
  const sync = useSync();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((value) => value + 1);
  const connected = isConnected();
  const role = getDeviceRole();
  const [link, setLink] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inviteRole, setInviteRole] = useState<DeviceRole>("till");
  const [invite, setInvite] = useState<{ code: string; expiresAt: string; link: string; local: boolean; who: string; pin: string } | null>(null);
  const [sellerName, setSellerName] = useState("");
  const [sellerPin, setSellerPin] = useState("");
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!isConnected() || getDeviceRole() !== "owner") return;
    try {
      const result = await listDevices(getServerUrl(), getDeviceKey());
      setDevices(result.devices);
      setCurrentId(result.currentId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Liste des appareils indisponible.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, version]);

  async function connect(event: React.FormEvent) {
    event.preventDefault();
    const { server: url, code } = parseInviteLink(link);
    if (!url || !code) {
      setError("Collez le lien d'invitation complet reçu du gérant.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const enrolled = await enroll(url, code, deviceLabel());
      setServerUrl(url);
      setDeviceKey(enrolled.key);
      setDeviceRole(enrolled.role);
      setLink("");
      setMessage("Appareil connecté.");
      refresh();
      await sync.sync(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Connexion impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function makeInvite() {
    setError(null);
    let sellerId = "";
    if (inviteRole === "till") {
      const pinError = validatePin(sellerPin);
      if (!sellerName.trim()) return setError("Indiquez le nom du vendeur.");
      if (pinError) return setError(pinError);
    }
    setBusy(true);
    try {
      if (inviteRole === "till") {
        // The seller is created first and synced, so the till finds them ready on arrival.
        sellerId = createId();
        await saveSeller({ id: sellerId, name: sellerName.trim(), pin: sellerPin, role: "seller", active: true, updatedAt: new Date().toISOString() });
        await sync.sync(true);
      }
      const created = await createInvite(getServerUrl(), getDeviceKey(), inviteRole);
      const { link, local } = buildInviteLink(created, sellerId || undefined);
      setInvite({ code: created.code, expiresAt: created.expiresAt, link, local, who: inviteRole === "till" ? sellerName.trim() : "", pin: inviteRole === "till" ? sellerPin : "" });
      setSellerName("");
      setSellerPin("");
      setCopied(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Invitation impossible.");
    } finally {
      setBusy(false);
    }
  }

  function shareLink() {
    if (!invite) return;
    const text = `${invite.who ? `Bonjour ${invite.who}, v` : "V"}oici ton accès à la caisse Boutik-Vinker. Ouvre ce lien sur ton téléphone, puis installe l'application : ${invite.link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  }

  async function copyLink() {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.link);
      setCopied(true);
    } catch {
      setError("Copie impossible : sélectionnez le lien à la main.");
    }
  }

  async function revoke(device: DeviceInfo) {
    if (!window.confirm(`Retirer « ${device.name} » ? Cet appareil ne pourra plus se synchroniser.`)) return;
    try {
      await revokeDevice(getServerUrl(), getDeviceKey(), device.id);
      refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Retrait impossible.");
    }
  }

  function leave() {
    if (!window.confirm("Déconnecter cet appareil ? Ses données restent ici, mais il ne se synchronise plus.")) return;
    disconnect();
    setMessage("Appareil déconnecté.");
    refresh();
  }

  return (
    <section className="card" style={{ marginTop: 12 }} data-version={version}>
      <h3>Synchronisation et appareils</h3>
      {!connected && (
        <form onSubmit={(event) => void connect(event)}>
          <label className="field">
            <span>Lien d'invitation</span>
            <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Collez le lien reçu du gérant" inputMode="url" autoCapitalize="none" autoComplete="off" />
          </label>
          <button className="primary" type="submit" disabled={busy}>Connecter cet appareil</button>
        </form>
      )}
      {connected && (
        <>
          <div className="actions">
            <button type="button" className="primary" onClick={() => void sync.sync(true)}>Synchroniser maintenant</button>
            <button type="button" className="ghost" onClick={leave}>Déconnecter</button>
          </div>
        </>
      )}
      {message && <p className="ok-note">{message}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {connected && role === "owner" && (
        <>
          <h3 style={{ marginTop: 16 }}>Inviter un appareil</h3>
          <div className="actions">
            <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as DeviceRole)} aria-label="Type d'appareil">
              <option value="till">Caisse (vendeur)</option>
              <option value="owner">Appareil gérant</option>
            </select>
          </div>
          {inviteRole === "till" && (
            <div className="form-grid two" style={{ marginTop: 8 }}>
              <label className="field"><span>Nom du vendeur</span><input value={sellerName} onChange={(event) => setSellerName(event.target.value)} autoComplete="off" /></label>
              <label className="field"><span>Son code PIN</span><input value={sellerPin} onChange={(event) => setSellerPin(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))} inputMode="numeric" placeholder={`${PIN_LENGTH} chiffres`} autoComplete="off" /></label>
            </div>
          )}
          <button type="button" className="primary" disabled={busy} style={{ marginTop: 8 }} onClick={() => void makeInvite()}>{inviteRole === "till" ? "Créer l'accès caisse" : "Créer une invitation"}</button>
          {invite && (
            <div style={{ marginTop: 10 }}>
              <p className="lede">
                {invite.who ? `Accès prêt pour ${invite.who}. Envoyez-lui ce lien : il installe et ouvre la caisse. Dites-lui seulement son code PIN (${invite.pin}).` : "Envoyez ce lien à l'autre appareil et ouvrez-le : tout est rempli automatiquement."}
                {" "}Valable jusqu'à {formatDateTimeFr(invite.expiresAt)}, une seule fois.
              </p>
              {invite.local && <p className="alert" role="alert">{LOCAL_LINK_WARNING}</p>}
              <input readOnly value={invite.link} onFocus={(event) => event.target.select()} aria-label="Lien d'invitation" />
              <div className="actions" style={{ marginTop: 8 }}>
                <button type="button" className="primary" onClick={() => void shareLink()}>Envoyer par WhatsApp</button>
                <button type="button" className="ghost" onClick={() => void copyLink()}>{copied ? "Lien copié" : "Copier le lien"}</button>
              </div>
            </div>
          )}
          <h3 style={{ marginTop: 16 }}>Appareils connectés</h3>
          {devices.length === 0 && <p className="muted">Aucun appareil.</p>}
          {devices.map((device) => (
            <div className="seller-row" key={device.id}>
              <span>
                {device.name}{device.id === currentId ? " (cet appareil)" : ""}
                <br />
                <small className="muted">
                  {roleLabel(device.role)} · {device.revoked ? "retiré" : device.lastSeen ? `vu ${formatDateTimeFr(device.lastSeen)}` : "jamais vu"}
                </small>
              </span>
              {!device.revoked && device.id !== currentId && (
                <button type="button" className="danger-btn" onClick={() => void revoke(device)}>Retirer</button>
              )}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
