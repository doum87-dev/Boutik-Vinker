import { roundFcfa } from "./money";
import { roundQty } from "./units";

/**
 * Coût unitaire moyen pondéré (CUMP), par unité de base.
 *
 * À chaque entrée :
 *   si le stock est nul ou négatif, le CUMP devient le coût de l'entrée ;
 *   sinon nouveau CUMP = (stock × CUMP + valeur de l'entrée) / (stock + quantité entrée).
 *
 * Une vente ne change pas le CUMP. Le coût de la ligne est figé au CUMP du moment,
 * arrondi au franc CFA le plus proche. Le bénéfice est le prix de vente moins ce coût.
 *
 * Un stock négatif (deux caisses hors ligne qui vendent le même reste) est conservé.
 * L'entrée suivante le comble et repart du coût de cette entrée.
 */
export function receiveStock(
  stockBase: number,
  avgCost: number,
  incomingBase: number,
  incomingValue: number,
): { stockBase: number; avgCost: number } {
  const incoming = roundQty(incomingBase);
  if (!(incoming > 0)) throw new Error("Quantité d'entrée invalide");
  if (!Number.isFinite(incomingValue) || incomingValue < 0) throw new Error("Coût invalide");

  const costPerBase = incomingValue / incoming;
  const newStock = roundQty(stockBase + incoming);
  const newAvg = stockBase <= 0 ? costPerBase : (stockBase * avgCost + incomingValue) / (stockBase + incoming);
  return { stockBase: newStock, avgCost: newAvg };
}

export function lineCostFromAverage(baseQuantity: number, avgCost: number): number {
  return roundFcfa(baseQuantity * avgCost);
}

export function lineProfit(revenue: number, cost: number): number {
  return roundFcfa(revenue - cost);
}
