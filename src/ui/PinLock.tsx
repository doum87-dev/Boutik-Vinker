import { useState } from "react";
import type { Seller } from "../domain/types";
import { Mark } from "./icons";

export function PinLock({ sellers, storeName, onEnter }: { sellers: Seller[]; storeName: string; onEnter: (sellerId: string) => void }) {
  const active = sellers.filter((seller) => seller.active);
  const [selected, setSelected] = useState<string>(active.find((seller) => seller.role === "owner")?.id ?? active[0]?.id ?? "");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [fails, setFails] = useState(0);

  function press(digit: string) {
    if (Date.now() < lockedUntil) return;
    const next = (pin + digit).slice(0, 4);
    setPin(next);
    setError(null);
    if (next.length === 4) {
      const seller = active.find((item) => item.id === selected);
      if (seller && seller.pin === next) {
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
    }
  }

  return (
    <main className="gate">
      <div className="gate-card">
        <Mark />
        <p className="kicker">{storeName}</p>
        <h1>Qui est à la caisse ?</h1>
        <div className="seller-pick">
          {active.map((seller) => (
            <button key={seller.id} type="button" className={seller.id === selected ? "choice on" : "choice"} onClick={() => { setSelected(seller.id); setPin(""); setError(null); }}>
              <span>{seller.name}</span>
              <small>{seller.role === "owner" ? "Gérant" : "Vendeur"}</small>
            </button>
          ))}
        </div>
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
      </div>
    </main>
  );
}
