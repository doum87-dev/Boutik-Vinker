import { useCallback, useEffect, useState } from "react";
import { deviceLabel, disconnect, getDeviceKey, getDeviceRole, getServerUrl, isConnected, normalizeServerUrl, setDeviceKey, setDeviceRole, setServerUrl, type DeviceRole } from "../sync/config";
import { createInvite, enroll, listDevices, revokeDevice, type DeviceInfo } from "../sync/http";
import { useSync } from "./sync-context";

const dateTime = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Abidjan", dateStyle: "short", timeStyle: "short" });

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
  const [server, setServer] = useState(getServerUrl());
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inviteRole, setInviteRole] = useState<DeviceRole>("till");
  const [invite, setInvite] = useState<{ code: string; expiresAt: string; link: string } | null>(null);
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
    const url = normalizeServerUrl(server);
    if (!url || !code.trim()) {
      setError("Indiquez l'adresse du serveur et le code d'invitation.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const enrolled = await enroll(url, code, deviceLabel());
      setServerUrl(url);
      setDeviceKey(enrolled.key);
      setDeviceRole(enrolled.role);
      setCode("");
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
    setBusy(true);
    setError(null);
    try {
      const created = await createInvite(getServerUrl(), getDeviceKey(), inviteRole);
      const link = `${window.location.origin}${window.location.pathname}?serveur=${encodeURIComponent(getServerUrl())}&invite=${created.code}`;
      setInvite({ ...created, link });
      setCopied(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Invitation impossible.");
    } finally {
      setBusy(false);
    }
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
            <span>Adresse du serveur</span>
            <input value={server} onChange={(event) => setServer(event.target.value)} placeholder="https://…" inputMode="url" />
          </label>
          <label className="field">
            <span>Code d'invitation</span>
            <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" />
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
            <button type="button" className="primary" disabled={busy} onClick={() => void makeInvite()}>Créer une invitation</button>
          </div>
          {invite && (
            <div style={{ marginTop: 10 }}>
              <p className="money" style={{ letterSpacing: 2 }}>{invite.code}</p>
              <p className="lede">Valable jusqu'à {dateTime.format(new Date(invite.expiresAt))}. Sur l'autre appareil, ouvrez ce lien :</p>
              <input readOnly value={invite.link} onFocus={(event) => event.target.select()} aria-label="Lien d'invitation" />
              <button type="button" className="ghost" style={{ marginTop: 8 }} onClick={() => void copyLink()}>{copied ? "Lien copié" : "Copier le lien"}</button>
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
                  {roleLabel(device.role)} · {device.revoked ? "retiré" : device.lastSeen ? `vu ${dateTime.format(new Date(device.lastSeen))}` : "jamais vu"}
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
