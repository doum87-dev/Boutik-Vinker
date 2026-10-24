import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { createAppsScriptBackend } from "../sync/appsScript";
import { getScriptUrl } from "../sync/config";
import { syncWithBackend } from "../sync/engine";

interface SyncValue {
  online: boolean;
  syncing: boolean;
  error: string | null;
  pending: number;
  configured: boolean;
  sync: (manual?: boolean) => Promise<void>;
  dismiss: () => void;
}

const SyncContext = createContext<SyncValue | null>(null);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState(() => Boolean(getScriptUrl()));
  const pending = useLiveQuery(() => db.operations.filter((operation) => !operation.synced).count(), [], 0) ?? 0;

  const sync = useCallback(async (manual = false) => {
    const url = getScriptUrl();
    setConfigured(Boolean(url));
    if (!url) {
      if (manual) setError("Ajoutez l'adresse Apps Script dans les réglages.");
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("Hors ligne. Les opérations restent sur cet appareil.");
      return;
    }
    setSyncing(true);
    try {
      await syncWithBackend(createAppsScriptBackend(url));
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Échec de la synchronisation.");
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    const on = () => {
      setOnline(true);
      void sync(false);
    };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const timer = window.setInterval(() => {
      if (navigator.onLine && getScriptUrl()) void sync(false);
    }, 30_000);
    if (navigator.onLine && getScriptUrl()) void sync(false);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.clearInterval(timer);
    };
  }, [sync]);

  const value = useMemo<SyncValue>(
    () => ({ online, syncing, error, pending, configured, sync, dismiss: () => setError(null) }),
    [online, syncing, error, pending, configured, sync],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error("Sync absente");
  return value;
}
