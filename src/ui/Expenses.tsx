import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { changeLedgerKind, saveLedgerEntry, saveLedgerVoid } from "../db/repository";
import { abidjanDateISO, formatDateFr, periodRange, type Period } from "../domain/dates";
import { createId } from "../domain/id";
import { addPermission, EXPENSE_CATEGORIES, LEDGER_KINDS, ledgerDirection, ledgerKindLabel, ledgerStamp, loanBalances, summarizeExpenses, treasury, voidPermission } from "../domain/ledger";
import { formatFcfa, parseIntegerFcfa } from "../domain/money";
import { inPeriod } from "../domain/dates";
import { PAYMENT_METHODS, type CashMethod, type LedgerEntry, type LedgerKind } from "../domain/types";
import { useLedger } from "./hooks";
import { can } from "../domain/permissions";
import { FORBIDDEN_TEXT, useManagerRights } from "./permissions";
import { useSession } from "./session";

const PERIODS: { id: Period; label: string }[] = [
  { id: "today", label: "Aujourd'hui" },
  { id: "week", label: "Cette semaine" },
  { id: "month", label: "Ce mois" },
];

/** Owner-only: the shop's expenses, the money put in and the loans to pay back. */
export function ExpensesPage() {
  const { seller } = useSession();
  const allowed = useManagerRights();
  const entries = useLedger();
  const [period, setPeriod] = useState<Period>("month");
  const [adding, setAdding] = useState<{ kind: LedgerKind; loanId?: string } | null>(null);
  const [cancelling, setCancelling] = useState<LedgerEntry | null>(null);
  const [retyping, setRetyping] = useState<LedgerEntry | null>(null);
  const all = entries ?? [];

  const range = periodRange(period);
  const summary = useMemo(() => summarizeExpenses(all, range), [all, range.from, range.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const loans = useMemo(() => loanBalances(all), [all]);
  const totals = useMemo(() => treasury(all), [all]);
  const inRange = all.filter((entry) => inPeriod(ledgerStamp(entry), range)).sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
  const putIn = inRange.filter((entry) => !entry.voided && (entry.kind === "capital" || entry.kind === "loan")).reduce((sum, entry) => sum + entry.amount, 0);

  const addable = LEDGER_KINDS.filter((item) => item.id !== "loan_payment" && can(seller, addPermission(item.id)));
  const mayRepay = can(seller, "loanPay");
  if (seller.role !== "owner" || !allowed) return <p>Les dépenses sont réservées au gérant, sur son appareil.</p>;
  if (!can(seller, "expenses")) return <p>{FORBIDDEN_TEXT}</p>;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Dépenses et fonds</h2>
          <p className="lede">Charges de la boutique, argent injecté et prêts à rembourser.</p>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Période">
        {PERIODS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={period === item.id} onClick={() => setPeriod(item.id)}>{item.label}</button>)}
      </div>
      <section className="kpi-row kpi-scroll" aria-label="Résumé">
        <div className="kpi"><span>Dépenses</span><strong>{formatFcfa(summary.total)}</strong><small>{summary.byCategory[0] ? `surtout ${summary.byCategory[0].category.toLowerCase()}` : "aucune"}</small></div>
        <div className="kpi"><span>Argent injecté</span><strong>{formatFcfa(putIn)}</strong><small>apports et prêts</small></div>
        <div className={totals.owed > 0 ? "kpi warn" : "kpi"}><span>Prêts à rembourser</span><strong>{formatFcfa(totals.owed)}</strong><small>{loans.filter((item) => item.remaining > 0).length} en cours</small></div>
      </section>
      <p className="muted" style={{ margin: "0 0 8px" }}>Le bénéfice net (bénéfice moins dépenses) est sur l'<Link to="/">accueil</Link>. Les achats de marchandise se saisissent dans <Link to="/stock">Stock</Link>, pas ici.</p>

      {adding ? (
        <LedgerForm kind={adding.kind} loanId={adding.loanId} loans={loans.filter((item) => item.remaining > 0)} onClose={() => setAdding(null)} />
      ) : addable.length > 0 && (
        <div className="chips chips-wrap" role="group" aria-label="Nouvelle ligne">
          {addable.map((item) => <button key={item.id} type="button" className="ghost" onClick={() => setAdding({ kind: item.id })}>+ {item.label}</button>)}
        </div>
      )}

      {summary.byCategory.length > 0 && (
        <section className="card" aria-label="Dépenses par catégorie" style={{ marginTop: 10 }}>
          <h3>Par catégorie</h3>
          {summary.byCategory.map((item) => (
            <div key={item.category} className="row-between" style={{ padding: "3px 0" }}>
              <span>{item.category}</span>
              <strong>{formatFcfa(item.total)}</strong>
            </div>
          ))}
        </section>
      )}

      {loans.length > 0 && (
        <section className="card" aria-label="Prêts" style={{ marginTop: 10 }}>
          <h3>Prêts</h3>
          {loans.map(({ loan, paid, remaining }) => (
            <div key={loan.id} className="row-between" style={{ padding: "4px 0", gap: 8 }}>
              <span>
                <strong>{loan.party}</strong> · {formatDateFr(loan.date)}
                <br /><small className="muted">{formatFcfa(loan.amount)} reçus · {formatFcfa(paid)} remboursés</small>
              </span>
              {remaining > 0 && mayRepay ? (
                <button type="button" className="text-btn" onClick={() => setAdding({ kind: "loan_payment", loanId: loan.id })}>Rembourser · reste {formatFcfa(remaining)}</button>
              ) : remaining > 0 ? <span className="muted">reste {formatFcfa(remaining)}</span> : <span className="badge">Soldé</span>}
            </div>
          ))}
        </section>
      )}

      <section aria-label="Journal" style={{ marginTop: 12 }}>
        <h3>Journal</h3>
        {inRange.length === 0 && <p className="muted">Rien sur cette période.</p>}
        {inRange.map((entry) => (
          <article key={entry.id} className={entry.voided ? "ticket-row is-void" : "ticket-row"} style={{ marginTop: 6 }}>
            <time className="ticket-time">{formatDateFr(entry.date).slice(0, 5)}</time>
            <div className="ticket-main">
              <span className="ticket-items">{entry.kind === "expense" ? `${entry.category} · ${entry.label}` : `${ledgerKindLabel(entry.kind)}${entry.party ? ` · ${entry.party}` : ""}${entry.label ? ` · ${entry.label}` : ""}`}</span>
              <small className="muted">
                {PAYMENT_METHODS.find((item) => item.id === entry.paymentMethod)?.label} · {entry.sellerName}
                {entry.kind === "expense" && entry.party ? ` · ${entry.party}` : ""}
                {entry.voided ? ` · annulée par ${entry.voided.byName} (${entry.voided.reason})` : ""}
              </small>
            </div>
            <strong className={entry.voided ? "void-amount ticket-amount" : "ticket-amount"} style={{ color: entry.voided ? undefined : ledgerDirection(entry.kind) > 0 ? "var(--ok, #1a7f4b)" : undefined }}>
              {ledgerDirection(entry.kind) > 0 ? "+" : "−"}{formatFcfa(entry.amount)}
            </strong>
            <span className="ticket-actions">
              {!entry.voided && (entry.kind === "expense" || entry.kind === "capital") && can(seller, voidPermission(entry.kind)) && can(seller, addPermission(entry.kind === "expense" ? "capital" : "expense")) && <button type="button" className="text-btn" onClick={() => setRetyping(entry)}>Changer le type</button>}
              {!entry.voided && can(seller, voidPermission(entry.kind)) && <button type="button" className="text-btn" style={{ color: "var(--danger)" }} onClick={() => setCancelling(entry)}>Annuler</button>}
            </span>
          </article>
        ))}
      </section>
      {retyping && <RetypeDialog entry={retyping} onClose={() => setRetyping(null)} />}
      {cancelling && <CancelDialog entry={cancelling} onClose={() => setCancelling(null)} />}
    </div>
  );
}

function LedgerForm({ kind: initial, loanId: initialLoan, loans, onClose }: { kind: LedgerKind; loanId?: string; loans: ReturnType<typeof loanBalances>; onClose: () => void }) {
  const { seller } = useSession();
  const [kind] = useState(initial);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(abidjanDateISO());
  const [method, setMethod] = useState<CashMethod>("especes");
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [label, setLabel] = useState("");
  const [party, setParty] = useState("");
  const [loanId, setLoanId] = useState(initialLoan ?? loans[0]?.loan.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loan = loans.find((item) => item.loan.id === loanId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = parseIntegerFcfa(amount);
    setBusy(true);
    setError(null);
    try {
      if (value === null) throw new Error("Indiquez un montant en francs, supérieur à 0.");
      await saveLedgerEntry({
        id: createId(),
        createdAt: new Date().toISOString(),
        date,
        kind,
        amount: value,
        paymentMethod: method,
        category: kind === "expense" ? category : "",
        label: label.trim(),
        party: kind === "loan_payment" ? loan?.loan.party ?? "" : party.trim(),
        ...(kind === "loan_payment" ? { loanId } : {}),
        sellerId: seller.id,
        sellerName: seller.name,
      });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Ligne non enregistrée.");
      setBusy(false);
    }
  }

  const partyLabel = kind === "expense" ? "Payé à (facultatif)" : kind === "loan" ? "Prêteur" : "Origine (facultatif)";
  return (
    <form className="card" aria-label={ledgerKindLabel(kind)} onSubmit={(event) => void submit(event)}>
      <h3>{ledgerKindLabel(kind)}</h3>
      <p className="muted" style={{ marginBottom: 6 }}>
        {kind === "expense" ? "Une charge de la boutique. Si c'est de l'espèces du tiroir, le pointage de caisse en tient compte." : kind === "capital" ? "De l'argent que vous mettez dans la boutique : ce n'est pas une vente." : kind === "loan" ? "De l'argent emprunté, que vous devrez rembourser." : "Une échéance payée sur un prêt."}
      </p>
      <div className="form-grid two">
        <label className="field"><span>Montant (FCFA)</span><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="numeric" required autoFocus /></label>
        <label className="field"><span>Date</span><input type="date" value={date} max={abidjanDateISO()} onChange={(event) => setDate(event.target.value)} required /></label>
        <label className="field">
          <span>Moyen</span>
          <select aria-label="Moyen de paiement" value={method} onChange={(event) => setMethod(event.target.value as CashMethod)}>
            {PAYMENT_METHODS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        {kind === "expense" && (
          <label className="field">
            <span>Catégorie</span>
            <select aria-label="Catégorie" value={category} onChange={(event) => setCategory(event.target.value)}>
              {EXPENSE_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        )}
        {kind === "loan_payment" ? (
          <label className="field">
            <span>Prêt remboursé</span>
            <select aria-label="Prêt remboursé" value={loanId} onChange={(event) => setLoanId(event.target.value)}>
              {loans.map((item) => <option key={item.loan.id} value={item.loan.id}>{item.loan.party} · reste {formatFcfa(item.remaining)}</option>)}
            </select>
          </label>
        ) : (
          <label className="field"><span>{partyLabel}</span><input aria-label={partyLabel} value={party} onChange={(event) => setParty(event.target.value)} maxLength={120} required={kind === "loan"} /></label>
        )}
        <label className="field"><span>{kind === "expense" ? "Description" : "Note (facultatif)"}</span><input aria-label="Description" value={label} onChange={(event) => setLabel(event.target.value)} maxLength={120} required={kind === "expense"} placeholder={kind === "expense" ? "Ex. salaire d'Awa, mars" : ""} /></label>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="actions">
        <button className="primary" type="submit" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        <button type="button" className="text-btn" onClick={onClose}>Fermer</button>
      </div>
    </form>
  );
}

function CancelDialog({ entry, onClose }: { entry: LedgerEntry; onClose: () => void }) {
  const { seller } = useSession();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await saveLedgerVoid({ id: createId(), createdAt: new Date().toISOString(), entryId: entry.id, reason: reason.trim(), sellerId: seller.id, sellerName: seller.name });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "L'annulation n'a pas été enregistrée.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="cancel-ledger" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void confirm(event)}>
        <h2 id="cancel-ledger">Annuler cette ligne</h2>
        <p className="lede">{ledgerKindLabel(entry.kind)} · {formatFcfa(entry.amount)} · {formatDateFr(entry.date)}</p>
        <p className="alert" style={{ margin: "8px 0" }}>La ligne ne comptera plus, mais elle reste visible dans le journal. Cette action ne peut pas être défaite.</p>
        <label className="field"><span>Motif (obligatoire)</span><input aria-label="Motif de l'annulation" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} autoFocus required /></label>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button className="danger-btn" type="submit" disabled={busy || reason.trim().length < 3}>{busy ? "Annulation…" : "Annuler la ligne"}</button>
          <button type="button" className="text-btn" onClick={onClose}>Garder</button>
        </div>
      </form>
    </div>
  );
}


function RetypeDialog({ entry, onClose }: { entry: LedgerEntry; onClose: () => void }) {
  const { seller } = useSession();
  const target = entry.kind === "expense" ? "capital" : "expense";
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES.includes(entry.label as never) ? entry.label : EXPENSE_CATEGORIES[0]);
  const [label, setLabel] = useState(entry.label || entry.party);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await changeLedgerKind(entry.id, target, category, label, seller);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Le type n'a pas été changé.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="retype-ledger" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void confirm(event)}>
        <h2 id="retype-ledger">Changer le type</h2>
        <p className="lede">{ledgerKindLabel(entry.kind)} · {formatFcfa(entry.amount)} · {formatDateFr(entry.date)} → <strong>{ledgerKindLabel(target)}</strong></p>
        <p className="muted" style={{ margin: "8px 0" }}>L'ancienne ligne est annulée (elle reste visible) et une ligne identique est créée avec le bon type.</p>
        {target === "expense" && (
          <label className="field">
            <span>Catégorie</span>
            <select aria-label="Catégorie" value={category} onChange={(event) => setCategory(event.target.value)}>
              {EXPENSE_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        )}
        <label className="field"><span>{target === "expense" ? "Description" : "Note (facultatif)"}</span><input aria-label="Description" value={label} onChange={(event) => setLabel(event.target.value)} maxLength={120} required={target === "expense"} /></label>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button className="primary" type="submit" disabled={busy}>{busy ? "Enregistrement…" : "Changer le type"}</button>
          <button type="button" className="text-btn" onClick={onClose}>Garder</button>
        </div>
      </form>
    </div>
  );
}
