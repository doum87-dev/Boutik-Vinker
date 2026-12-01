import { lineRevenue } from "./money";
import { PIN_LENGTH } from "./pin";
import { ADJUSTMENT_REASONS, type ProductInput, type SaleInput, type SaleVoidInput, type StockAdjustmentInput, type StockEntryInput } from "./types";

export function validateProduct(input: ProductInput): string | null {
  if (!input.name.trim()) return "Indiquez le nom du produit.";
  if (input.name.trim().length > 80) return "Le nom est trop long.";
  if (!input.category.trim()) return "Choisissez une catégorie.";
  if (!input.baseUnitName.trim()) return "Indiquez l'unité de base.";
  if (!input.units.length) return "Ajoutez au moins une unité de vente.";
  const baseUnits = input.units.filter((unit) => Math.abs(unit.factor - 1) < 1e-9);
  if (baseUnits.length !== 1) return "Le produit doit avoir une seule unité de base (facteur 1).";
  for (const unit of input.units) {
    if (!unit.name.trim()) return "Chaque unité doit avoir un nom.";
    if (!(unit.factor > 0)) return "Le facteur de conversion doit être supérieur à zéro.";
    if (!Number.isInteger(unit.salePrice) || unit.salePrice < 0) {
      return "Le prix de vente doit être un nombre entier de francs CFA.";
    }
  }
  if (input.lowStockThreshold !== null && (!Number.isFinite(input.lowStockThreshold) || input.lowStockThreshold < 0)) {
    return "Le seuil d'alerte est invalide.";
  }
  return null;
}

export function validateStockEntry(input: StockEntryInput): string | null {
  if (!input.productId) return "Choisissez un produit.";
  if (!input.supplierName.trim()) return "Indiquez le fournisseur.";
  if (!(input.quantity > 0)) return "La quantité doit être supérieure à zéro.";
  if (!(input.factor > 0)) return "Unité invalide.";
  if (input.purchaseCost !== null && (!Number.isInteger(input.purchaseCost) || input.purchaseCost < 0)) {
    return "Le prix d'achat doit être un nombre entier de francs CFA.";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.businessDate)) return "Date d'entrée invalide.";
  if (input.expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.expiryDate)) return "Date de péremption invalide.";
  return null;
}

export function validateAdjustment(input: StockAdjustmentInput): string | null {
  if (!input.productId) return "Choisissez un produit.";
  if (!ADJUSTMENT_REASONS.some((reason) => reason.id === input.reason)) return "Choisissez un motif.";
  if (!Number.isFinite(input.baseDelta) || input.baseDelta === 0) return "La quantité doit être différente de zéro.";
  if (input.reason !== "correction" && input.reason !== "comptage" && input.baseDelta > 0) return "Une sortie de stock doit retirer des unités.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.businessDate)) return "Date invalide.";
  if (input.note.length > 200) return "La note est trop longue (200 caractères maximum).";
  return null;
}

export function validateSale(input: SaleInput, creditEnabled: boolean): string | null {
  if (!input.lines.length) return "Le panier est vide.";
  for (const line of input.lines) {
    if (!(line.quantity > 0)) return "Chaque quantité doit être supérieure à zéro.";
    if (!(line.factor > 0)) return "Unité invalide.";
    if (!Number.isInteger(line.unitPrice) || line.unitPrice < 0) return "Prix de vente invalide.";
  }
  if (input.paymentMethod === "credit") {
    if (!creditEnabled) return "Le crédit client est désactivé.";
    if (!input.customerId) return "Choisissez un client pour une vente à crédit.";
  }
  if (input.discount !== undefined) {
    const gross = input.lines.reduce((sum, line) => sum + lineRevenue(line.quantity, line.unitPrice), 0);
    if (!Number.isInteger(input.discount) || input.discount <= 0) return "La remise doit être un nombre entier de francs CFA.";
    if (input.discount >= gross) return "La remise doit rester inférieure au total du ticket.";
    const reason = (input.discountReason ?? "").trim();
    if (reason.length < 3) return "Indiquez le motif de la remise.";
    if (reason.length > 120) return "Le motif de la remise est trop long (120 caractères maximum).";
    if (!input.discountById || !input.discountByName) return "La remise doit être accordée par le gérant.";
  }
  return null;
}

export const VOID_REASON_MIN = 3;

export function validateSaleVoid(input: SaleVoidInput): string | null {
  if (!input.id || !input.saleId) return "Vente introuvable.";
  const reason = input.reason.trim();
  if (reason.length < VOID_REASON_MIN) return "Indiquez le motif de l'annulation.";
  if (reason.length > 200) return "Le motif est trop long (200 caractères maximum).";
  if (!input.sellerId || !input.sellerName) return "L'annulation doit être faite par le gérant.";
  return null;
}

export function validatePin(pin: string, length: number = PIN_LENGTH): string | null {
  if (!new RegExp(`^\\d{${length}}$`).test(pin)) return `Le code doit comporter ${length} chiffres.`;
  return null;
}
