import { useState } from "react";
import { can } from "../domain/permissions";
import { FORBIDDEN_TEXT } from "./permissions";
import { createId } from "../domain/id";
import type { Seller } from "../domain/types";
import { isWeakPin, PIN_LENGTH, pinLengthOf } from "../domain/pin";
import { validatePin } from "../domain/validate";
import { saveSeller } from "../db/repository";
import { useSellers } from "./hooks";
import { useSession } from "./session";

/** A random six-digit PIN that is not trivial (see isWeakPin). */
function newPin(): string {
  for (;;) {
    const value = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** PIN_LENGTH).padStart(PIN_LENGTH, "0");
    if (!isWeakPin(value) && !validatePin(value)) return value;
  }
}
import { useSync } from "./sync-context";
import { formatDateTimeFr } from "../domain/dates";
import { getDeviceRole, isConnected } from "../sync/config";
import { createTillLink, LOCAL_LINK_WARNING, whatsappUrl } from "../sync/inviteLink";

export function SellersPage() {
  const { seller } = useSession();
  const sellers = useSellers() ?? [];
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [role, setRole] = useState<Seller["role"]>("seller");
  const [error, setError] = useState<string | null>(null);
  const sync = useSync();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState<{ sellerId: string; name: string; pin: string; owner: boolean; link: string; local: boolean; expiresAt: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canInvite = isConnected() && getDeviceRole() === "owner";
  const oldCodes = sellers.filter((item) => item.active && pinLengthOf(item) !== PIN_LENGTH);
  if (seller.role !== "owner") return <p>Réservé au gérant.</p>;
  if (!can(seller, "sellers")) return <p>{FORBIDDEN_TEXT}</p>;

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const pinError = validatePin(pin);
    if (pinError) {
      setError(pinError);
      return;
    }
    const next: Seller = {
      id: createId(),
      name: name.trim(),
      pin,
      role,
      active: true,
      updatedAt: new Date().toISOString(),
    };
    try {
      await saveSeller(next);
      setName("");
      setPin("");
      setError(null);
      setRole("seller");
      if (canInvite) await makeLink(next, pin);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Vendeur non enregistré.");
    }
  }

  async function makeLink(target: Seller, knownPin = "") {
    setBusyId(target.id);
    setError(null);
    try {
      await sync.sync(true); // the seller must reach the server before the till arrives
      const created = await createTillLink(target.id, target.role === "owner" ? "owner" : "till");
      setShown({ sellerId: target.id, name: target.name, pin: knownPin, owner: target.role === "owner", ...created });
      setCopied(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Lien impossible à créer.");
    } finally {
      setBusyId(null);
    }
  }

  async function reset(target: Seller) {
    if (!window.confirm(`Réinitialiser l'accès de « ${target.name} » ? Un nouveau code PIN est créé (l'ancien ne marche plus)${canInvite ? " et un nouveau lien est généré" : ""}.`)) return;
    const fresh = newPin();
    try {
      await saveSeller({ ...target, pin: fresh, active: true, updatedAt: new Date().toISOString() });
      setError(null);
      setNotice(null);
      if (canInvite) await makeLink({ ...target, pin: fresh, active: true }, fresh);
      else setNotice(`Nouveau code PIN de ${target.name} : ${fresh}. Communiquez-le lui.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Réinitialisation impossible.");
    }
  }

  async function copy() {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.link);
      setCopied(true);
    } catch {
      setError("Copie impossible : sélectionnez le lien à la main.");
    }
  }

  async function toggle(target: Seller) {
    if (target.role === "owner" && target.active) {
      const owners = sellers.filter((item) => item.role === "owner" && item.active);
      if (owners.length <= 1) {
        setError("Gardez au moins un gérant actif.");
        return;
      }
    }
    await saveSeller({ ...target, active: !target.active, updatedAt: new Date().toISOString() });
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Vendeurs</h2>
        </div>
      </div>
      {oldCodes.length > 0 && (
        <p className="alert" role="status" style={{ marginBottom: 8 }}>
          {oldCodes.length} personne{oldCodes.length > 1 ? "s ont" : " a"} encore un code à 4 chiffres ({oldCodes.map((item) => item.name).join(", ")}). Un code à 6 chiffres est bien plus difficile à deviner : utilisez « Réinitialiser » pour en créer un nouveau.
        </p>
      )}
      <form className="card" onSubmit={(event) => void add(event)}>
        <div className="form-grid two">
          <label className="field"><span>Rôle</span>
            <select value={role} onChange={(event) => setRole(event.target.value as Seller["role"])}>
              <option value="seller">Vendeur (caisse)</option>
              <option value="owner">Gérant (accès complet)</option>
            </select>
          </label>
          <label className="field"><span>Nom</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label className="field"><span>Code PIN</span>
            <span style={{ display: "flex", gap: 8 }}>
              <input value={pin} placeholder={`${PIN_LENGTH} chiffres`} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))} inputMode="numeric" required style={{ flex: 1 }} />
              <button type="button" className="ghost" onClick={() => { setPin(newPin()); setError(null); }}>Générer un code</button>
            </span>
          </label>
        </div>
        {error && <p className="alert">{error}</p>}
        <button className="primary" type="submit">{canInvite ? "Ajouter et créer son lien" : role === "owner" ? "Ajouter un gérant" : "Ajouter un vendeur"}</button>
        {!canInvite && <p className="muted">Pour envoyer un lien d'installation, connectez d'abord cet appareil au serveur (Réglages).</p>}
      </form>
      {shown && (
        <section className="card" style={{ marginTop: 12 }} aria-label="Lien d'installation">
          <h3>Accès prêt pour {shown.name}</h3>
          <p className="lede">
            Envoyez-lui ce lien : il installe {shown.owner ? "l'application gérant" : "la caisse"} et ouvre directement son clavier PIN.{" "}
            {shown.pin ? `Dites-lui seulement son code PIN (${shown.pin}).` : "Donnez-lui son code PIN à part."}{" "}
            Valable jusqu'à {formatDateTimeFr(shown.expiresAt)}, une seule fois.
          </p>
          {shown.local && <p className="alert" role="alert">{LOCAL_LINK_WARNING}</p>}
          <input readOnly value={shown.link} onFocus={(event) => event.target.select()} aria-label="Lien d'installation" style={{ width: "100%" }} />
          <div className="actions" style={{ marginTop: 8 }}>
            <a className="primary" href={whatsappUrl(shown.name, shown.link, shown.owner)} target="_blank" rel="noopener noreferrer">Envoyer par WhatsApp</a>
            <button type="button" className="ghost" onClick={() => void copy()}>{copied ? "Lien copié" : "Copier le lien"}</button>
            <button type="button" className="text-btn" onClick={() => setShown(null)}>Fermer</button>
          </div>
        </section>
      )}
      {notice && <p className="ok-note" role="status" style={{ marginTop: 12 }}>{notice}</p>}
      <div className="product-list" style={{ marginTop: 12 }}>
        {sellers.map((item) => (
          <article key={item.id} className="product-card">
            <h3>{item.name}</h3>
            <span className="badge">{item.role === "owner" ? "Gérant" : "Vendeur"}</span>
            <p className="meta">{item.active ? "Actif" : "Inactif"}</p>
            <div className="actions" style={{ gridColumn: "1 / -1" }}>
              {canInvite && item.active && item.id !== seller.id && (
                <button type="button" className="primary" disabled={busyId === item.id} onClick={() => void makeLink(item)}>{busyId === item.id ? "Création…" : "Lien d'installation"}</button>
              )}
              {item.id !== seller.id && <button type="button" className="ghost" onClick={() => void reset(item)}>Réinitialiser</button>}
              <button type="button" className="ghost" onClick={() => void toggle(item)}>{item.active ? "Désactiver" : "Réactiver"}</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
