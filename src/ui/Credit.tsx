import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { customerBalance, reduceAll } from "../domain/reduce";
import { createId } from "../domain/id";
import { formatFcfa } from "../domain/money";
import { PAYMENT_METHODS, type CashMethod, type Customer, type Repayment } from "../domain/types";
import { saveCustomer, saveRepayment } from "../db/repository";
import { db } from "../db/db";
import { useCustomers, useSettingsRow } from "./hooks";
import { useSession } from "./session";
import { useLiveQuery } from "dexie-react-hooks";

export function CreditPage() {
  const { seller } = useSession();
  const settings = useSettingsRow();
  const customers = useCustomers() ?? [];
  const state = useLiveQuery(async () => reduceAll(await db.operations.toArray()), []);
  const balances = useMemo(() => {
    const map = new Map<string, number>();
    if (!state) return map;
    for (const customer of customers) map.set(customer.id, customerBalance(state, customer.id));
    return map;
  }, [state, customers]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  if (settings && !settings.creditEnabled) {
    return (
      <div>
        <h2>Crédit client</h2>
        <p className="lede">Le crédit est désactivé. Les ventes se font uniquement au comptant : espèces, Orange Money, MTN MoMo, Moov Money ou Wave.</p>
        {seller.role === "owner" && <p><Link to="/reglages">Activer le crédit dans les réglages</Link></p>}
      </div>
    );
  }

  async function addCustomer(event: React.FormEvent) {
    event.preventDefault();
    const customer: Customer = {
      id: createId(),
      name: name.trim(),
      phone: phone.trim(),
      note: "",
      updatedAt: new Date().toISOString(),
      archived: false,
    };
    try {
      await saveCustomer(customer);
      setName("");
      setPhone("");
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Client non enregistré.");
    }
  }

  const current = customers.find((customer) => customer.id === selected) ?? null;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Crédit client</h2>
          <p className="lede">Suivez les ardoises et les remboursements.</p>
        </div>
      </div>
      <form className="card" onSubmit={(event) => void addCustomer(event)}>
        <div className="form-grid two">
          <label className="field"><span>Nom du client</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label className="field"><span>Téléphone</span><input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" /></label>
        </div>
        {error && <p className="alert">{error}</p>}
        <button className="primary" type="submit">Ajouter le client</button>
      </form>
      <div className="product-list" style={{ marginTop: 12 }}>
        {customers.map((customer) => (
          <button key={customer.id} type="button" className="product-card" onClick={() => setSelected(customer.id)} style={{ textAlign: "left" }}>
            <h3>{customer.name}</h3>
            <strong>{formatFcfa(balances.get(customer.id) ?? 0)}</strong>
            <p className="meta">{customer.phone || "Sans téléphone"}</p>
          </button>
        ))}
      </div>
      {current && (
        <RepaymentForm
          customer={current}
          balance={balances.get(current.id) ?? 0}
          sellerId={seller.id}
          sellerName={seller.name}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function RepaymentForm({ customer, balance, sellerId, sellerName, onClose }: { customer: Customer; balance: number; sellerId: string; sellerName: string; onClose: () => void }) {
  const [amount, setAmount] = useState(String(balance));
  const [method, setMethod] = useState<CashMethod>("especes");
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const repayment: Repayment = {
      id: createId(),
      createdAt: new Date().toISOString(),
      customerId: customer.id,
      customerName: customer.name,
      amount: Number(amount),
      paymentMethod: method,
      sellerId,
      sellerName,
    };
    try {
      await saveRepayment(repayment);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Remboursement refusé.");
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void save(event)}>
        <h2>Remboursement · {customer.name}</h2>
        <p className="lede">Solde : {formatFcfa(balance)}</p>
        <label className="field"><span>Montant</span><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="numeric" required /></label>
        <label className="field">
          <span>Mode</span>
          <select aria-label="Mode de remboursement" value={method} onChange={(event) => setMethod(event.target.value as CashMethod)}>
            {PAYMENT_METHODS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        {error && <p className="alert">{error}</p>}
        <div className="actions">
          <button className="primary green" type="submit">Enregistrer le remboursement</button>
          <button type="button" className="text-btn" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </div>
  );
}
