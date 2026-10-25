import { Link } from "react-router-dom";
import { useSession } from "./session";

export function MorePage() {
  const { seller, lock } = useSession();
  const owner = seller.role === "owner";
  const links = [
    owner ? { to: "/credit", title: "Crédit client", text: "Ardoises et remboursements. Désactivé tant que vous ne l'activez pas." } : null,
    !owner ? { to: "/credit", title: "Crédit client", text: "Encaisser un remboursement si le gérant a activé le crédit." } : null,
    owner ? { to: "/vendeurs", title: "Vendeurs", text: "Codes PIN de l'équipe." } : null,
    owner ? { to: "/reglages", title: "Réglages", text: "Nom de la boutique, péremption, synchronisation." } : null,
    owner ? { to: "/stock", title: "Stock", text: "Entrées fournisseurs et coût moyen." } : null,
  ].filter((item): item is { to: string; title: string; text: string } => Boolean(item));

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
            <p className="lede">{item.text}</p>
          </Link>
        ))}
      </div>
      <button type="button" className="primary" style={{ marginTop: 16 }} onClick={lock}>Verrouiller la caisse</button>
    </div>
  );
}
