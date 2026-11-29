import { useEffect, useState } from "react";

type Status = "checking" | "ready" | "preparing" | "dev" | "insecure" | "unsupported";

async function readStatus(): Promise<Status> {
  if (import.meta.env.DEV) return "dev";
  if (typeof window === "undefined" || !window.isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator) || typeof caches === "undefined") return "unsupported";
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.active || !navigator.serviceWorker.controller) return "preparing";
    const names = (await caches.keys()).filter((name) => name.includes("precache"));
    for (const name of names) {
      const cache = await caches.open(name);
      const urls = (await cache.keys()).map((request) => new URL(request.url).pathname);
      // The page and at least one script are stored: the app can start without a network.
      if (urls.some((path) => path.endsWith("/index.html")) && urls.some((path) => path.endsWith(".js"))) return "ready";
    }
    return "preparing";
  } catch {
    return "unsupported";
  }
}

const TEXT: Record<Status, string> = {
  checking: "Vérification du mode hors ligne…",
  ready: "Prêt hors ligne : l'application s'ouvrira sans connexion.",
  preparing: "Préparation du mode hors ligne… Gardez la connexion et laissez cette page ouverte quelques secondes.",
  dev: "Version de développement : pas de mode hors ligne. Utilisez la version de production (npm run build, puis npm run preview).",
  insecure: "Mode hors ligne indisponible : ouvrez l'application depuis une adresse https (ou localhost), puis installez-la depuis cette adresse.",
  unsupported: "Ce navigateur ne permet pas le mode hors ligne.",
};

/** Tells whether the app was fully stored on this device and will open without a network. */
export function OfflineStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    let attempts = 0;
    const check = async () => {
      const next = await readStatus();
      if (cancelled) return;
      setStatus(next);
      attempts += 1;
      if (next === "preparing" && attempts < 40) timer = window.setTimeout(() => void check(), 2000);
    };
    void check();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <p className={status === "ready" ? "ok-note" : status === "checking" ? "muted" : "alert"} role="status" aria-live="polite">
      {status === "ready" && "✓ "}
      {TEXT[status]}
    </p>
  );
}
