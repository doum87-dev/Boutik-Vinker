import { useState } from "react";
import { saveSeller } from "../db/repository";
import { isHashedPin, verifyPin } from "../domain/pin";
import type { Seller } from "../domain/types";
import { getSellerHint, setSellerHint } from "../sync/config";
import { InstallBanner } from "./install";
import { Mark } from "./icons";

export function PinLock({ sellers, storeName, logo, onEnter }: { sellers: Seller[]; storeName: string; logo?: string; onEnter: (sellerId: string) => void }) {
  const active = sellers.filter((seller) => seller.active);
  const hinted = active.find((seller) => seller.id === getSellerHint());
  const [showAll, setShowAll] = useState(!hinted);
  const [selected, setSelected] = useState<string>(hinted?.id ?? active.find((seller) => seller.role === "owner")?.id ?? active[0]?.id ?? "");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [fails, setFails] = useState(0);

  const [checking, setChecking] = useState(false);

  async function check(seller: Seller | undefined, entered: string) {
    setChecking(true);
    try {
      if (seller && (await verifyPin(entered, seller.pin))) {
        if (!isHashedPin(seller.pin)) {
          // Old clear-text code: store it hashed from now on.
          await saveSeller({ ...seller, pin: entered, updatedAt: new Date().toISOString() }).catch(() => undefined);
        }
        onEnter(seller.id);
        return;
      }
      const count = fails + 1;
      setFails(count);
      setPin("");
      if (count >= 5) {
        setLockedUntil(Date.now() + 15_000);
        setFails(0);
        setError("Trop d'essais. Patientez 15 secondes.");
      } else {
        setError("Code incorrect.");
      }
    } finally {
      setChecking(false);
    }
  }

  function press(digit: string) {
    if (checking || Date.now() < lockedUntil) return;
    const next = (pin + digit).slice(0, 4);
    setPin(next);
    setError(null);
    if (next.length === 4) void check(active.find((item) => item.id === selected), next);
  }

  return (
    <main className="gate">
      <div className="gate-card">
        <Mark logo={logo} />
        <p className="kicker">{storeName}</p>
        <h1>{showAll ? "Qui est à la caisse ?" : `Bonjour ${hinted?.name}`}</h1>
        {!showAll && <p className="lede">Entrez votre code à 4 chiffres.</p>}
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
          {[0, 1, 2, 3].map((index) => <i key={index} className={index < pin.length ? "on" : ""} />)}
        </div>
        <p className="sr-only" aria-live="polite">{pin.length} chiffre{pin.length > 1 ? "s" : ""} saisi{pin.length > 1 ? "s" : ""}</p>
        {error && <p className="alert" role="alert">{error}</p>}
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
