import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import "@fontsource/sora/400.css";
import "@fontsource/sora/500.css";
import "@fontsource/sora/600.css";
import "@fontsource/sora/700.css";
import "@fontsource/sora/800.css";
import { rebuildProjections } from "./db/repository";
import { captureServerFromLocation } from "./sync/config";
import { isIosBrowser, isStandalone } from "./sync/installFirst";
import { enrollPendingInvite } from "./sync/enrollment";
import App from "./App";
import "./styles.css";

// iPhone, not yet installed: the address keeps the invitation so the home-screen icon inherits it.
captureServerFromLocation(isIosBrowser() && !isStandalone());
// Empêche le navigateur d'effacer les ventes locales quand l'espace manque.
void navigator.storage?.persist?.().catch(() => false);
if (import.meta.env.PROD) {
  registerSW({ immediate: true });
}

const root = document.getElementById("root");
if (!root) throw new Error("Racine introuvable");

void enrollPendingInvite()
  .catch(() => undefined)
  .then(() => rebuildProjections())
  .catch(() => undefined)
  .finally(() => {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
