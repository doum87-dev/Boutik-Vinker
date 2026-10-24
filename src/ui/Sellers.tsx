import { useState } from "react";
import { createId } from "../domain/id";
import type { Seller } from "../domain/types";
import { validatePin } from "../domain/validate";
import { saveSeller } from "../db/repository";
import { useSellers } from "./hooks";
import { useSession } from "./session";

export function SellersPage() {
  const { seller } = useSession();
  const sellers = useSellers() ?? [];
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (seller.role !== "owner") return <p>Réservé au gérant.</p>;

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
      role: "seller",
      active: true,
      updatedAt: new Date().toISOString(),
    };
    try {
      await saveSeller(next);
      setName("");
      setPin("");
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Vendeur non enregistré.");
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
          <p className="lede">Chaque personne a son code. Le gérant voit les bénéfices et les coûts.</p>
        </div>
      </div>
      <form className="card" onSubmit={(event) => void add(event)}>
        <div className="form-grid two">
          <label className="field"><span>Nom</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label className="field"><span>Code PIN</span><input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" required /></label>
        </div>
        {error && <p className="alert">{error}</p>}
        <button className="primary" type="submit">Ajouter un vendeur</button>
      </form>
      <div className="product-list" style={{ marginTop: 12 }}>
        {sellers.map((item) => (
          <article key={item.id} className="product-card">
            <h3>{item.name}</h3>
            <span className="badge">{item.role === "owner" ? "Gérant" : "Vendeur"}</span>
            <p className="meta">Code {item.pin} · {item.active ? "actif" : "inactif"}</p>
            <button type="button" onClick={() => void toggle(item)}>{item.active ? "Désactiver" : "Réactiver"}</button>
          </article>
        ))}
      </div>
    </div>
  );
}
