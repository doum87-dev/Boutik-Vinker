import { NavLink, Outlet } from "react-router-dom";
import { can } from "../domain/permissions";
import { useSession } from "./session";
import { useSync } from "./sync-context";
import { BackupBanner } from "./BackupBanner";
import { Icon, Mark } from "./icons";
import { THEME_LABEL, useTheme } from "./theme";

export function Layout() {
  const { seller, settings, lock } = useSession();
  const sync = useSync();
  const theme = useTheme();
  const owner = seller.role === "owner";
  const links = [
    { to: "/", label: "Accueil", icon: "home" as const, end: true },
    { to: "/vente", label: "Vente", icon: "sale" as const, end: false },
    { to: "/produits", label: "Produits", icon: "box" as const, end: false },
    ...(owner && can(seller, "stock") ? [{ to: "/stock", label: "Stock", icon: "stock" as const, end: false }] : []),
    { to: "/plus", label: "Plus", icon: "more" as const, end: false },
  ];

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <Mark logo={settings?.logo} />
          <div>
            <strong className="wordmark">Boutik</strong>
            <small>Vinker</small>
          </div>
        </div>
        <nav aria-label="Navigation principale">
          {links.map((link) => (
            <NavLink key={link.to} to={link.to} end={link.end} className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}>
              <Icon name={link.icon} />
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <strong>{seller.name}</strong>
          <span>{owner ? "Gérant" : "Vendeur"} · {settings?.storeName ?? "Boutique"}</span>
          <button type="button" className="ghost" style={{ marginTop: 10 }} onClick={lock}>Verrouiller</button>
        </div>
      </aside>
      <div>
        <main className="main">
        <header className="topbar">
          <div>
            <p className="wordmark mobile-brand">Boutik-Vinker</p>
            <p className="who">{settings?.storeName ?? "Boutik-Vinker"}</p>
            <strong>{seller.name}</strong>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className={sync.error ? "sync-pill is-error" : "sync-pill"} onClick={() => void sync.sync(true)}>
              <i className={sync.online ? "dot on" : "dot"} />
              {syncLabel(sync)}
            </button>
            <button type="button" className="lock-inline theme-btn" onClick={theme.next} aria-label={`Thème : ${THEME_LABEL[theme.choice]}. Changer.`} title={`Thème : ${THEME_LABEL[theme.choice]} (cliquer pour changer)`}>
              <Icon name={theme.choice === "dark" ? "moon" : theme.choice === "light" ? "sun" : "auto"} />
              <span className="theme-label">{THEME_LABEL[theme.choice]}</span>
            </button>
            <button type="button" className="lock-inline" onClick={lock} aria-label="Verrouiller">
              <Icon name="lock" />
            </button>
          </div>
        </header>
        <BackupBanner />
        {sync.error && (
          <div className="banner" role="status">
            {sync.error} <button type="button" className="text-btn" onClick={sync.dismiss}>Fermer</button>
          </div>
        )}
        <Outlet />
        </main>
      </div>
      <nav className="bottom-nav" aria-label="Navigation mobile">
        {links.map((link) => (
          <NavLink key={link.to} to={link.to} end={link.end} className={({ isActive }) => (isActive ? "active" : "")}>
            <Icon name={link.icon} />
            {link.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function syncLabel(sync: { configured: boolean; online: boolean; syncing: boolean; pending: number; progress: number }): string {
  if (!sync.configured) return "Sur cet appareil";
  if (sync.syncing) return sync.progress > 0 ? `Synchro… ${sync.progress.toLocaleString("fr-FR")} reçues` : "Synchro…";
  if (!sync.online) return sync.pending ? `${sync.pending} à envoyer` : "Hors ligne";
  if (sync.pending) return `${sync.pending} à envoyer`;
  return "À jour";
}
