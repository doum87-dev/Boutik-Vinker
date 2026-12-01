import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { createId } from "../domain/id";
import { formatFcfa } from "../domain/money";
import { PAYMENT_METHODS, type CashMethod, type Customer, type Repayment } from "../domain/types";
import { creditBalances, saveCustomer, saveRepayment } from "../db/repository";
import { useCustomers, useSettingsRow } from "./hooks";
import { useSession } from "./session";
import { useLiveQuery } from "dexie-react-hooks";

export function CreditPage() {
  const { seller } = useSession();
  const settings = useSettingsRow();
  const customers = useCustomers() ?? [];
  const owed = useLiveQuery(() => creditBalances(), []);
  const balances = useMemo(() => {
    const map = new Map<string, number>();
    if (!owed) return map;
    for (const customer of customers) map.set(customer.id, owed[customer.id] ?? 0);
    return map;
  }, [owed, customers]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

  if (settings && !settings.creditEnabled) {
    return (
      <div>
        <h2>Crédit client</h2>
        <p className="lede">Le crédit est désactivé.</p>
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
  const owing = customers.filter((customer) => (balances.get(customer.id) ?? 0) > 0);
  const totalOwed = owing.reduce((sum, customer) => sum + (balances.get(customer.id) ?? 0), 0);
  const needle = query.trim().toLowerCase();
  // Who owes the most comes first: that is who the shop has to call.
  const listed = customers
    .filter((customer) => !needle || customer.name.toLowerCase().includes(needle) || customer.phone.includes(needle))
    .sort((a, b) => (balances.get(b.id) ?? 0) - (balances.get(a.id) ?? 0) || a.name.localeCompare(b.name, "fr"));
  const formOpen = adding || customers.length === 0;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Crédit client</h2>
        </div>
      </div>
      <div className="kpi-row" aria-label="Résumé du crédit">
        <div className={totalOwed > 0 ? "kpi warn" : "kpi"}><span>Total dû</span><strong>{formatFcfa(totalOwed)}</strong><small>par {owing.length} client{owing.length > 1 ? "s" : ""}</small></div>
        <div className="kpi"><span>Clients</span><strong>{customers.length}</strong><small>{owing.length} avec un solde</small></div>
      </div>
      {formOpen ? (
        <form className="card" onSubmit={(event) => void addCustomer(event)}>
          <div className="form-grid two">
            <label className="field"><span>Nom du client</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label>
            <label className="field"><span>Téléphone</span><input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" /></label>
          </div>
          {error && <p className="alert">{error}</p>}
          <div className="actions">
            <button className="primary" type="submit">Ajouter le client</button>
            {customers.length > 0 && <button type="button" className="text-btn" onClick={() => setAdding(false)}>Fermer</button>}
          </div>
        </form>
      ) : (
        <button type="button" className="ghost" onClick={() => setAdding(true)}>+ Nouveau client</button>
      )}
      {customers.length > 5 && (
        <input className="search" type="search" aria-label="Chercher un client" placeholder="Chercher un client (nom, téléphone)" value={query} onChange={(event) => setQuery(event.target.value)} style={{ marginTop: 10, width: "100%" }} />
      )}
      {listed.length === 0 && customers.length > 0 && <p className="muted" style={{ marginTop: 10 }}>Aucun client ne correspond.</p>}
      <div className="credit-list">
        {listed.map((customer) => {
          const due = balances.get(customer.id) ?? 0;
          return (
            <button key={customer.id} type="button" className="credit-row" onClick={() => setSelected(customer.id)} aria-label={`${customer.name}, solde ${formatFcfa(due)}`}>
              <span className="credit-who">
                <strong>{customer.name}</strong>
                <small className="muted">{customer.phone || "Sans téléphone"}</small>
              </span>
              {due > 0 ? <strong className="credit-due">{formatFcfa(due)}</strong> : <span className="badge">À jour</span>}
            </button>
          );
        })}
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
          <button className="primary" type="submit" disabled={!(Number(amount) > 0)} style={{ flex: 1 }}>Enregistrer le remboursement</button>
          <button type="button" className="text-btn" onClick={onClose}>Annuler</button>
        </div>
      </form>
    </div>
  );
}
