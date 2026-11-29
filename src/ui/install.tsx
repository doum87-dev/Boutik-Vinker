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
