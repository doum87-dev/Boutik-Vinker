import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

// The browser fires this once, early: keep it so any screen can offer the install.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    listeners.forEach((listener) => listener());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((listener) => listener());
  });
}

const DISMISS_KEY = "boutik.installDismissedAt";
const DISMISS_DAYS = 7;

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

function isInstalled(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Invites the user to put the app on the home screen (one tap on Android, steps on iPhone). */
export function InstallBanner() {
  const [, refresh] = useState(0);
  useEffect(() => {
    const listener = () => refresh((value) => value + 1);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);
  if (isInstalled()) return null;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (deferred) {
    return (
      <button type="button" className="primary" style={{ width: "100%", marginTop: 14 }} onClick={() => void deferred?.prompt()}>
        Installer l'application sur ce téléphone
      </button>
    );
  }
  if (ios) return <p className="lede" style={{ marginTop: 14 }}>Pour installer : touchez Partager, puis « Sur l'écran d'accueil ».</p>;
  return null;
}

/**
 * Offers the installation by itself, a few seconds after the app opens, on whatever screen the user is on:
 * a one-tap button where the browser allows it (Android, Chrome, Edge), steps on iPhone.
 * "Plus tard" hides it for a week; once installed it never shows again.
 */
export function InstallPrompt() {
  const [, refresh] = useState(0);
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const listener = () => refresh((value) => value + 1);
    listeners.add(listener);
    const timer = window.setTimeout(() => setReady(true), 4000);
    return () => {
      listeners.delete(listener);
      window.clearTimeout(timer);
    };
  }, []);
  if (!ready || hidden || isInstalled() || recentlyDismissed()) return null;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (!deferred && !ios) return null;

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* private mode: it will simply show again next time */
    }
    setHidden(true);
  }

  async function install() {
    const event = deferred;
    if (!event) return;
    await event.prompt();
    deferred = null;
    dismiss();
  }

  return (
    <aside className="install-prompt" role="dialog" aria-label="Installer l'application">
      <div>
        <strong>Installer Boutik-Vinker</strong>
        <p>{deferred ? "Ajoutez l'application à l'écran d'accueil : elle s'ouvre plus vite et marche sans réseau." : "Touchez Partager, puis « Sur l'écran d'accueil » : l'application s'ouvre plus vite et marche sans réseau."}</p>
      </div>
      <div className="install-actions">
        {deferred && <button type="button" className="primary" onClick={() => void install()}>Installer</button>}
        <button type="button" className="text-btn" onClick={dismiss}>{deferred ? "Plus tard" : "Compris"}</button>
      </div>
    </aside>
  );
}
