import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { AuthError, createHttpBackend } from "../sync/http";
import { getDeviceKey, getDeviceRole, getServerUrl, isConnected, setDeviceKey } from "../sync/config";
import { syncWithBackend } from "../sync/engine";

interface SyncValue {
  online: boolean;
  syncing: boolean;
  error: string | null;
  pending: number;
  /** Operations fetched so far during a sync in progress (0 when idle). */
  progress: number;
  configured: boolean;
  sync: (manual?: boolean) => Promise<void>;
  dismiss: () => void;
}

const SyncContext = createContext<SyncValue | null>(null);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [configured, setConfigured] = useState(() => isConnected());
  const pending = useLiveQuery(() => db.operations.filter((operation) => !operation.synced).count(), [], 0) ?? 0;

  const sync = useCallback(async (manual = false) => {
    const url = getServerUrl();
    const key = getDeviceKey();
    setConfigured(Boolean(url && key));
    if (!url || !key) {
      if (manual) setError("Connectez cet appareil avec un code d'invitation (Réglages).");
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("Hors ligne. Les opérations restent sur cet appareil.");
      return;
    }
    setSyncing(true);
    try {
      const { rejected } = await syncWithBackend(createHttpBackend(url, key), setProgress);
      setError(
        rejected
          ? `${rejected} modification(s) refusée(s) : ${getDeviceRole() === "till" ? "cet appareil est une caisse, seul un appareil gérant modifie la boutique." : "non autorisée par le serveur."}`
          : null,
      );
    } catch (caught) {
      if (caught instanceof AuthError) {
        setDeviceKey("");
        setConfigured(false);
      }
      if (manual || caught instanceof AuthError) setError(caught instanceof Error ? caught.message : "Échec de la synchronisation.");
    } finally {
      setProgress(0);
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
      if (navigator.onLine && isConnected()) void sync(false);
    }, 30_000);
    if (navigator.onLine && isConnected()) void sync(false);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.clearInterval(timer);
    };
  }, [sync]);

  const value = useMemo<SyncValue>(
    () => ({ online, syncing, error, pending, progress, configured, sync, dismiss: () => setError(null) }),
    [online, syncing, error, pending, progress, configured, sync],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error("Sync absente");
  return value;
}
