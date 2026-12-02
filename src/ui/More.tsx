import { Link } from "react-router-dom";
import { OfflineStatus } from "./OfflineStatus";
import { can } from "../domain/permissions";
import { useSession } from "./session";

export function MorePage() {
  const { seller, lock } = useSession();
  const owner = seller.role === "owner";
  const links = [
    { to: "/ventes", title: "Historique des ventes" },
    owner ? { to: "/credit", title: "Crédit client" } : null,
    !owner ? { to: "/credit", title: "Crédit client" } : null,
    owner && can(seller, "sellers") ? { to: "/vendeurs", title: "Vendeurs" } : null,
    owner && can(seller, "settings") ? { to: "/reglages", title: "Réglages" } : null,
    owner && can(seller, "stock") ? { to: "/stock", title: "Stock" } : null,
    owner && can(seller, "expenses") ? { to: "/depenses", title: "Dépenses et fonds" } : null,
    owner && can(seller, "reports") ? { to: "/rapports", title: "Rapports" } : null,
    owner && can(seller, "reports") ? { to: "/pointage", title: "Pointage de fin de journée" } : null,
  ].filter((item): item is { to: string; title: string } => Boolean(item));

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Plus</h2>
          <p className="lede">{seller.name} · {owner ? "Gérant" : "Vendeur"}</p>
        </div>
      </div>
      <div className="grid-2">
        {links.map((item) => (
          <Link key={item.to} to={item.to} className="card" style={{ textDecoration: "none" }}>
            <h3>{item.title}</h3>
          </Link>
        ))}
      </div>
      <section className="card" style={{ marginTop: 12 }} aria-label="Mode hors ligne">
        <h3>Mode hors ligne</h3>
        <OfflineStatus />
      </section>
      <button type="button" className="primary" style={{ marginTop: 16 }} onClick={lock}>Verrouiller la caisse</button>
    </div>
  );
}
