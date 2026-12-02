/**
 * What an owner may do. Every right is granted by default; the administrator (control tower) can take some away
 * from one owner. Only the administrator writes these: the server keeps the stored value whatever a device pushes.
 */
export const OWNER_PERMISSIONS = [
  { id: "discount", group: "Ventes", label: "Accorder des remises", help: "Remise sur un ticket de vente" },
  { id: "voidSale", group: "Ventes", label: "Annuler des ventes", help: "Annulation d'un ticket, avec remise en stock" },
  { id: "products", group: "Catalogue et stock", label: "Modifier produits et prix", help: "Créer, modifier, importer des produits" },
  { id: "stock", group: "Catalogue et stock", label: "Gérer le stock", help: "Entrées, sorties, ajustements, comptage" },
  { id: "expenses", group: "Dépenses, fonds et prêts", label: "Voir dépenses, fonds et prêts", help: "Accès à la page et au bénéfice net de l'accueil. Sans lui, aucun des droits ci-dessous ne sert" },
  { id: "expenseAdd", group: "Dépenses, fonds et prêts", label: "Ajouter des dépenses", help: "Loyer, salaires, transport…" },
  { id: "expenseVoid", group: "Dépenses, fonds et prêts", label: "Annuler des dépenses", help: "Supprimer une dépense saisie" },
  { id: "fundsAdd", group: "Dépenses, fonds et prêts", label: "Ajouter des fonds injectés", help: "Argent mis dans la boutique" },
  { id: "fundsVoid", group: "Dépenses, fonds et prêts", label: "Annuler des fonds injectés", help: "Supprimer un apport saisi" },
  { id: "loansAdd", group: "Dépenses, fonds et prêts", label: "Enregistrer des prêts reçus", help: "Argent emprunté" },
  { id: "loanPay", group: "Dépenses, fonds et prêts", label: "Rembourser des prêts", help: "Saisir une échéance payée" },
  { id: "loansVoid", group: "Dépenses, fonds et prêts", label: "Annuler des prêts et remboursements", help: "Supprimer un prêt ou une échéance" },
  { id: "reports", group: "Administration", label: "Rapports et pointage", help: "Rapports, pointage de fin de journée" },
  { id: "sellers", group: "Administration", label: "Gérer les vendeurs", help: "Ajouter, codes PIN, rôles. À retirer aussi si le gérant est restreint" },
  { id: "settings", group: "Administration", label: "Réglages de la boutique", help: "Nom, logo, crédit, sauvegardes" },
] as const;

export type PermissionId = (typeof OWNER_PERMISSIONS)[number]["id"];
export type PermissionMap = Partial<Record<PermissionId, boolean>>;

export const PERMISSION_IDS: readonly string[] = OWNER_PERMISSIONS.map((item) => item.id);

export function permissionLabel(id: string): string {
  return OWNER_PERMISSIONS.find((item) => item.id === id)?.label ?? id;
}

/** Keeps only known rights, and only the ones taken away (a missing right is a granted right). */
export function normalizePermissions(raw: unknown): PermissionMap | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const result: PermissionMap = {};
  for (const id of PERMISSION_IDS) if ((raw as Record<string, unknown>)[id] === false) result[id as PermissionId] = false;
  return Object.keys(result).length ? result : undefined;
}

export function can(seller: { role: string; permissions?: PermissionMap } | null | undefined, permission: PermissionId): boolean {
  return seller?.role === "owner" && seller.permissions?.[permission] !== false;
}
