import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { backupAgeLabel, backupDue } from "../domain/backup";
import { getFirstSeen, getLastBackup, getSnoozeUntil, snoozeBackup } from "../sync/backupState";
import { outcomeMessage, runBackup } from "./backup";
import { useSession } from "./session";
import { useSync } from "./sync-context";

/**
 * A device with no server holds the only copy of the shop. Each week it saves a backup file by itself when it can
 * (a folder the owner picked, with permission still granted), and otherwise asks for one click.
 */
export function BackupBanner() {
  const { seller } = useSession();
  const sync = useSync();
  const watched = seller.role === "owner" && !sync.configured;
  const [due, setDue] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    if (!watched) return setDue(false);
    if (!backupDue(Date.now(), getLastBackup(), getFirstSeen(), getSnoozeUntil())) return setDue(false);
    // Overdue: try without a click first (works with a folder whose permission is still granted).
    try {
      const outcome = await runBackup(false);
      if (outcome.kind !== "needs-click") {
        setMessage(outcomeMessage(outcome));
        return setDue(false);
      }
    } catch {
      /* fall through to the reminder */
    }
    setDue(true);
  }, [watched]);

  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), 10 * 60_000);
    const visible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [check]);

  async function saveNow() {
    setBusy(true);
    try {
      setMessage(outcomeMessage(await runBackup(true)));
      setDue(false);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "La sauvegarde a échoué.");
    } finally {
      setBusy(false);
    }
  }

  if (message && !due) {
    return (
      <p className="ok-note" role="status" style={{ marginBottom: 12 }}>
        {message} <button type="button" className="text-btn" style={{ minHeight: 0 }} onClick={() => setMessage(null)}>Fermer</button>
      </p>
    );
  }
  if (!due) return null;
  return (
    <div className="backup-banner" role="status">
      <span>
        <strong>Pensez à sauvegarder.</strong> Vos données ne sont que sur cet appareil (dernière sauvegarde : {backupAgeLabel(Date.now(), getLastBackup())}).
      </span>
      <span className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void saveNow()}>{busy ? "Sauvegarde…" : "Sauvegarder maintenant"}</button>
        <button type="button" className="text-btn" onClick={() => { snoozeBackup(); setDue(false); }}>Plus tard</button>
        <Link to="/reglages#sauvegarde">Réglages</Link>
      </span>
    </div>
  );
}
