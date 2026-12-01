import { useEffect, useState } from "react";
import { saveSeller } from "../db/repository";
import { afterFailure, isLocked, NO_LOCK, readLock, remainingSeconds, waitLabel, writeLock } from "../domain/lockout";
import { isHashedPin, pinLengthOf, verifyPin } from "../domain/pin";
import type { Seller } from "../domain/types";
import { getDeviceRole, getSellerHint, setSellerHint } from "../sync/config";
import { InstallBanner } from "./install";
import { Mark } from "./icons";

export function PinLock({ sellers, storeName, logo, onEnter }: { sellers: Seller[]; storeName: string; logo?: string; onEnter: (sellerId: string) => void }) {
  // The server does not send owners' verifiers to a till (an owner signs in on an owner device), so they are not offered here.
  const onTill = getDeviceRole() === "till";
  const active = sellers.filter((seller) => seller.active && !(onTill && seller.role === "owner"));
  const hinted = active.find((seller) => seller.id === getSellerHint());
  const [showAll, setShowAll] = useState(!hinted);
  const [selected, setSelected] = useState<string>(hinted?.id ?? active.find((seller) => seller.role === "owner")?.id ?? active[0]?.id ?? "");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The lock-out lives in storage, so reloading the page does not clear it.
  const [lock, setLock] = useState(readLock);
  const [now, setNow] = useState(() => Date.now());
  const locked = isLocked(lock, now);
  const length = pinLengthOf(active.find((item) => item.id === selected) ?? {});

  useEffect(() => {
    if (!isLocked(lock, Date.now())) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [lock]);

  const [checking, setChecking] = useState(false);

  async function check(seller: Seller | undefined, entered: string) {
    setChecking(true);
    try {
      if (seller && (await verifyPin(entered, seller.pin))) {
        if (!isHashedPin(seller.pin)) {
          // Old clear-text code: store it hashed from now on.
          await saveSeller({ ...seller, pin: entered, pinLength: pinLengthOf(seller), updatedAt: new Date().toISOString() }).catch(() => undefined);
        }
        writeLock(NO_LOCK);
        setLock(NO_LOCK);
        onEnter(seller.id);
        return;
      }
      const failed = afterFailure(readLock(), Date.now());
      writeLock(failed);
      setLock(failed);
      setNow(Date.now());
      setPin("");
      setError(isLocked(failed, Date.now()) ? null : "Code incorrect.");
    } finally {
      setChecking(false);
    }
  }

  function press(digit: string) {
    if (checking || isLocked(lock, Date.now())) return;
    const next = (pin + digit).slice(0, length);
    setPin(next);
    setError(null);
    if (next.length === length) void check(active.find((item) => item.id === selected), next);
  }

  return (
    <main className="gate">
      <div className="gate-card pin-gate">
        <Mark logo={logo} />
        <p className="kicker">{storeName}</p>
        <h1>{showAll ? "Qui est à la caisse ?" : `Bonjour ${hinted?.name}`}</h1>
        {!showAll && <p className="lede">Entrez votre code à {length} chiffres.</p>}
        <div className="seller-pick">
          {(showAll ? active : []).map((seller) => (
            <button key={seller.id} type="button" className={seller.id === selected ? "choice on" : "choice"} onClick={() => { setSelected(seller.id); setPin(""); setError(null); }}>
              <span>{seller.name}</span>
              <small>{seller.role === "owner" ? "Gérant" : "Vendeur"}</small>
            </button>
          ))}
        </div>
        {!showAll && (
          <button type="button" className="text-btn" onClick={() => { setSellerHint(""); setShowAll(true); }}>Ce n'est pas moi</button>
        )}
        <div className="pin-dots" aria-hidden="true">
          {Array.from({ length }, (_, index) => <i key={index} className={index < pin.length ? "on" : ""} />)}
        </div>
        <p className="sr-only" aria-live="polite">{pin.length} chiffre{pin.length > 1 ? "s" : ""} saisi{pin.length > 1 ? "s" : ""}</p>
        {locked && <p className="alert" role="alert">Trop d'essais. Patientez {waitLabel(remainingSeconds(lock, now))}.</p>}
        {error && !locked && <p className="alert" role="alert">{error}</p>}
        <div className="pin-pad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
            <button key={digit} type="button" onClick={() => press(digit)}>{digit}</button>
          ))}
          <button type="button" onClick={() => setPin("")}>Effacer</button>
          <button type="button" onClick={() => press("0")}>0</button>
          <button type="button" onClick={() => setPin((value) => value.slice(0, -1))}>⌫</button>
        </div>
        <InstallBanner />
        <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>Version {__APP_BUILD__}</p>
      </div>
    </main>
  );
}
