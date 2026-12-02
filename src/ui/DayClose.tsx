import { useLiveQuery } from "dexie-react-hooks";
import { can } from "../domain/permissions";
import { FORBIDDEN_TEXT } from "./permissions";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { db } from "../db/db";
import { saveDayClosing } from "../db/repository";
import { closingGap, dayTotals } from "../domain/closing";
import { abidjanDateISO, addCalendarDays, formatDateFr, formatDateTimeFr } from "../domain/dates";
import { createId } from "../domain/id";
import { formatFcfa } from "../domain/money";
import { PAYMENT_METHODS, type DayClosing } from "../domain/types";
import { useAllSales, useLedger, useSales } from "./hooks";
import { useSession } from "./session";

export function DayClosePage() {
  const { seller } = useSession();
  const sales = useSales() ?? [];
  const allSales = useAllSales() ?? [];
  const repayments = useLiveQuery(() => db.repayments.toArray(), []) ?? [];
  const ledger = useLedger() ?? [];
  const closings = useLiveQuery(() => db.dayClosings.toArray(), []) ?? [];
  const [date, setDate] = useState(abidjanDateISO());
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const totals = useMemo(() => dayTotals(sales, repayments, date, ledger), [sales, repayments, date, ledger]);
  if (seller.role !== "owner") return <p>Le pointage est réservé au gérant.</p>;
  if (!can(seller, "reports")) return <p>{FORBIDDEN_TEXT}</p>;

  const previous = closings.filter((closing) => closing.date === date).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  const dayLedger = ledger.filter((entry) => !entry.voided && entry.date === date);
  const active = totals.methods.filter((method) => method.expected > 0 || method.count > 0);
  const countedNumber = (id: string): number | null => {
    const text = (counted[id] ?? "").trim().replace(/\s/g, "");
    if (text === "") return null;
    const value = Number(text);
    return Number.isInteger(value) && value >= 0 ? value : Number.NaN;
  };
  const anyInvalid = totals.methods.some((method) => Number.isNaN(countedNumber(method.method)));

  function changeDate(next: string) {
    setDate(next);
    setCounted({});
    setChecked(new Set());
    setNote("");
    setSaved(false);
    setError(null);
  }

  function toggle(id: string) {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function save() {
    if (anyInvalid) {
      setError("Un montant constaté est invalide (nombre entier de francs CFA).");
      return;
    }
    const countedValues: Record<string, number> = {};
    const expectedValues: Record<string, number> = {};
    for (const method of totals.methods) {
      expectedValues[method.method] = method.expected;
      const value = countedNumber(method.method);
      if (value !== null) countedValues[method.method] = value;
    }
    if (!Object.keys(countedValues).length && !checked.size) {
      setError("Saisissez au moins un montant constaté ou pointez une transaction.");
      return;
    }
    const closing: DayClosing = {
      id: createId(),
      createdAt: new Date().toISOString(),
      date,
      expected: expectedValues,
      counted: countedValues,
      checkedSaleIds: [...checked],
      note: note.trim(),
      sellerId: seller.id,
      sellerName: seller.name,
    };
    setBusy(true);
    setError(null);
    try {
      await saveDayClosing(closing);
      setSaved(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  const gapTotal = totals.methods.reduce((sum, method) => {
    const gap = closingGap(method.expected, countedNumber(method.method));
    return sum + (gap === null || Number.isNaN(gap) ? 0 : gap);
  }, 0);

  const daySales = sales.filter((sale) => sale.createdAt.slice(0, 10) === date);
  const dayVoided = allSales.filter((sale) => sale.voided && sale.createdAt.slice(0, 10) === date);
  const voidedAfterCheck = previous ? dayVoided.filter((sale) => sale.voided && sale.voided.at > previous.createdAt) : [];
  const creditTotal = daySales.filter((sale) => sale.paymentMethod === "credit").reduce((sum, sale) => sum + sale.total, 0);
  const takenTotal = totals.methods.reduce((sum, method) => sum + method.expected, 0);
  const countedCount = active.filter((method) => countedNumber(method.method) !== null).length;
  const hasGap = active.some((method) => {
    const gap = closingGap(method.expected, countedNumber(method.method));
    return gap !== null && !Number.isNaN(gap) && gap !== 0;
  });
  const needsNote = hasGap && !note.trim();

  function shareSummary() {
    const lines = active.map((method) => {
      const label = PAYMENT_METHODS.find((item) => item.id === method.method)?.label ?? method.method;
      const value = countedNumber(method.method);
      const gap = closingGap(method.expected, value);
      const status = gap === null || Number.isNaN(gap) ? "non compté" : gap === 0 ? "conforme" : gap < 0 ? `manque ${formatFcfa(-gap)}` : `excédent ${formatFcfa(gap)}`;
      return `• ${label} : attendu ${formatFcfa(method.expected)}, compté ${value === null || Number.isNaN(value) ? "—" : formatFcfa(value)} (${status})`;
    });
    const text = [`Pointage du ${formatDateFr(date)} · ${seller.name}`, `Encaissé : ${formatFcfa(takenTotal)} · ${daySales.length} vente${daySales.length > 1 ? "s" : ""}`, ...lines, note.trim() ? `Note : ${note.trim()}` : ""].filter(Boolean).join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Pointage de fin de journée</h2>
        </div>
        <Link to="/plus">Retour</Link>
      </div>
      <div className="actions" style={{ marginBottom: 8, alignItems: "flex-end" }}>
        <label className="field" style={{ margin: 0 }}>
          <span>Journée</span>
          <input type="date" value={date} max={abidjanDateISO()} onChange={(event) => changeDate(event.target.value || abidjanDateISO())} />
        </label>
        <button type="button" className="chip" onClick={() => changeDate(addCalendarDays(abidjanDateISO(), -1))}>Hier</button>
        <button type="button" className="chip" onClick={() => changeDate(abidjanDateISO())}>Aujourd'hui</button>
      </div>
      {previous && (
        <p className="ok-note">Pointage déjà enregistré pour le {formatDateFr(date)} par {previous.sellerName} le {formatDateTimeFr(previous.createdAt)}. Un nouveau pointage s'ajoute à l'historique ; l'ancien est conservé.</p>
      )}

      {voidedAfterCheck.length > 0 && previous && (
        <p className="alert" role="status" style={{ margin: "8px 0" }}>
          {voidedAfterCheck.length} vente{voidedAfterCheck.length > 1 ? "s" : ""} de cette journée {voidedAfterCheck.length > 1 ? "ont été annulées" : "a été annulée"} après le pointage du {formatDateTimeFr(previous.createdAt)} : les montants attendus ont changé, refaites le pointage.
        </p>
      )}
      {dayVoided.length > 0 && (
        <section className="card" aria-label="Ventes annulées" style={{ margin: "8px 0" }}>
          <h3>Ventes annulées ce jour (non comptées)</h3>
          {dayVoided.map((sale) => (
            <div className="line" key={sale.id} style={{ gridTemplateColumns: "1fr auto" }}>
              <span>
                {sale.sellerName} · {sale.lines.map((line) => line.productName).join(", ")}
                <br /><small className="muted">{sale.voided?.reason} · par {sale.voided?.byName} le {sale.voided ? formatDateTimeFr(sale.voided.at) : ""}</small>
              </span>
              <strong className="void-amount">{formatFcfa(sale.total)}</strong>
            </div>
          ))}
        </section>
      )}
      {dayLedger.length > 0 && (
        <p className="muted" style={{ margin: "6px 0" }}>
          Le montant attendu tient compte de {dayLedger.length} mouvement{dayLedger.length > 1 ? "s" : ""} de la journée : dépenses et remboursements de prêts en moins, fonds injectés et prêts reçus en plus. <Link to="/depenses">Voir</Link>
        </p>
      )}
      {active.length === 0 && <p className="muted">Aucun encaissement le {formatDateFr(date)}.</p>}
      {active.length > 0 && (
        <section className="card" aria-label="Résumé de la journée">
          <h3>Résumé du {formatDateFr(date)}</h3>
          <div className="line" style={{ gridTemplateColumns: "1fr auto" }}>
            <span>Encaissé</span>
            <strong className="money">{formatFcfa(takenTotal)}</strong>
          </div>
          <div className="line" style={{ gridTemplateColumns: "1fr auto" }}>
            <span>Ventes</span>
            <strong>{daySales.length}</strong>
          </div>
          {creditTotal > 0 && (
            <div className="line" style={{ gridTemplateColumns: "1fr auto" }}>
              <span>Vendu à crédit (non encaissé)</span>
              <strong>{formatFcfa(creditTotal)}</strong>
            </div>
          )}
          <p className="muted" aria-live="polite">{countedCount}/{active.length} moyen{active.length > 1 ? "s" : ""} de paiement compté{countedCount > 1 ? "s" : ""}</p>
        </section>
      )}
      {active.length > 0 && (
        <section className="card" style={{ marginTop: 12 }} aria-label="Montants par moyen de paiement">
          <h3>Comptez et saisissez</h3>
          {active.map((method) => {
            const label = PAYMENT_METHODS.find((item) => item.id === method.method)?.label ?? method.method;
            const gap = closingGap(method.expected, countedNumber(method.method));
            return (
              <div key={method.method} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
                <div>
                  <strong>{label}</strong>
                  <div className="muted">Attendu : {formatFcfa(method.expected)} · {method.count} encaissement{method.count > 1 ? "s" : ""}</div>
                  {gap !== null && !Number.isNaN(gap) && (
                    <div style={{ color: gap === 0 ? "var(--ok)" : "var(--danger)" }}>
                      {gap === 0 ? "Conforme" : gap < 0 ? `Il manque ${formatFcfa(-gap)}` : `Excédent de ${formatFcfa(gap)}`}
                    </div>
                  )}
                </div>
                <div style={{ display: "grid", gap: 4, justifyItems: "end" }}>
                  <input
                    aria-label={`Montant constaté en ${label}`}
                    value={counted[method.method] ?? ""}
                    onChange={(event) => setCounted((current) => ({ ...current, [method.method]: event.target.value }))}
                    inputMode="numeric"
                    placeholder={method.method === "especes" ? "Espèces comptées" : "Montant reçu"}
                    style={{ width: 130, minHeight: 36 }}
                  />
                  <button type="button" className="text-btn" onClick={() => setCounted((current) => ({ ...current, [method.method]: String(method.expected) }))}>Montant exact</button>
                </div>
              </div>
            );
          })}
          <p className="muted" aria-live="polite">Écart total : <strong style={{ color: gapTotal === 0 ? undefined : "var(--danger)" }}>{formatFcfa(gapTotal)}</strong></p>
        </section>
      )}

      {totals.mobileSales.length > 0 && (
        <section className="card" style={{ marginTop: 12 }} aria-label="Transactions mobile money">
          <h3>Transactions mobile money · {checked.size}/{totals.mobileSales.length} pointées</h3>
          <p className="muted">Cochez chaque transaction retrouvée sur le relevé de l'opérateur.</p>
          <button type="button" className="text-btn" onClick={() => setChecked(checked.size === totals.mobileSales.length ? new Set() : new Set(totals.mobileSales.map((sale) => sale.id)))}>
            {checked.size === totals.mobileSales.length ? "Tout décocher" : "Tout pointer"}
          </button>
          {totals.mobileSales.map((sale) => {
            const label = PAYMENT_METHODS.find((item) => item.id === sale.paymentMethod)?.label ?? sale.paymentMethod;
            return (
              <label key={sale.id} className="line" style={{ gridTemplateColumns: "auto 1fr auto", alignItems: "center", cursor: "pointer" }}>
                <input type="checkbox" checked={checked.has(sale.id)} onChange={() => toggle(sale.id)} aria-label={`Pointer ${label} ${formatFcfa(sale.total)}`} />
                <span>
                  <strong>{label}</strong> · {formatDateTimeFr(sale.createdAt).slice(11)} · {sale.sellerName}
                  <br />
                  <small className="muted">{sale.paymentRef ? `Réf. ${sale.paymentRef}` : "Sans référence"}</small>
                </span>
                <strong>{formatFcfa(sale.total)}</strong>
              </label>
            );
          })}
        </section>
      )}

      {active.length > 0 && (
        <>
          <label className="field" style={{ marginTop: 12 }}>
            <span>Note (facultatif)</span>
            <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} placeholder="Ex. 500 F rendus en trop au client" />
          </label>
          {needsNote && <p className="muted" role="status">Il y a un écart : ajoutez une note pour l'expliquer (conseillé).</p>}
          {error && <p className="alert" role="alert">{error}</p>}
          {saved && <p className="ok-note" role="status">Pointage enregistré{hasGap ? `, avec un écart de ${formatFcfa(gapTotal)}` : ", tout est conforme"}.</p>}
          <div className="actions">
            <button type="button" className="primary" disabled={busy} onClick={() => void save()}>{busy ? "Enregistrement…" : saved ? "Enregistrer à nouveau" : "Enregistrer le pointage"}</button>
            {saved && <button type="button" className="ghost" onClick={shareSummary}>Envoyer le résumé (WhatsApp)</button>}
          </div>
        </>
      )}

      {closings.length > 0 && (
        <section className="card" style={{ marginTop: 12 }} aria-label="Historique des pointages">
          <h3>Derniers pointages</h3>
          {closings
            .slice()
            .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
            .slice(0, 10)
            .map((closing) => {
              const gap = Object.entries(closing.counted).reduce((sum, [method, value]) => sum + (value - (closing.expected[method] ?? 0)), 0);
              return (
                <div key={closing.id} className="line" style={{ gridTemplateColumns: "1fr auto" }}>
                  <div>
                    <strong>{formatDateFr(closing.date)}</strong>
                    <div className="muted">{closing.sellerName} · {formatDateTimeFr(closing.createdAt)}{closing.note ? ` · ${closing.note}` : ""}</div>
                  </div>
                  <span className={gap === 0 ? "badge ok" : "badge danger"}>{gap === 0 ? "Conforme" : formatFcfa(gap)}</span>
                </div>
              );
            })}
        </section>
      )}
    </div>
  );
}
