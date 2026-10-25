import { CATEGORIES } from "./types";

/**
 * Assortiment de départ pour une supérette en Côte d'Ivoire.
 * Les prix de vente sont des montants indicatifs en FCFA, à corriger.
 * Pas de code-barres, pas de stock, pas de prix d'achat : le gérant les ajoute ensuite.
 */
export interface CatalogueArticle {
  key: string;
  name: string;
  category: (typeof CATEGORIES)[number];
  lowStockThreshold: number;
  units: Array<{ name: string; factor: number; salePrice: number }>;
}

type UnitSpec = [name: string, factor: number, salePrice: number];

function article(
  key: string,
  name: string,
  category: CatalogueArticle["category"],
  lowStockThreshold: number,
  units: UnitSpec[],
): CatalogueArticle {
  return {
    key,
    name,
    category,
    lowStockThreshold,
    units: units.map(([unitName, factor, salePrice]) => ({ name: unitName, factor, salePrice })),
  };
}

export const STARTER_CATALOGUE: CatalogueArticle[] = [
  article("awa-15", "Eau minérale Awa 1,5 L", "Boissons", 6, [
    ["bouteille", 1, 400],
    ["paquet de 6", 6, 2200],
  ]),
  article("celtiq-15", "Eau minérale Celtiq 1,5 L", "Boissons", 6, [
    ["bouteille", 1, 350],
    ["paquet de 6", 6, 1900],
  ]),
  article("awa-05", "Eau minérale Awa 0,5 L", "Boissons", 12, [
    ["bouteille", 1, 250],
    ["fardeau de 12", 12, 2600],
  ]),
  article("coca-33", "Coca-Cola 33 cl", "Boissons", 6, [
    ["bouteille", 1, 400],
    ["paquet de 6", 6, 2200],
  ]),
  article("fanta-33", "Fanta orange 33 cl", "Boissons", 6, [
    ["bouteille", 1, 400],
    ["paquet de 6", 6, 2200],
  ]),
  article("sprite-33", "Sprite 33 cl", "Boissons", 6, [
    ["bouteille", 1, 400],
    ["paquet de 6", 6, 2200],
  ]),
  article("youki-30", "Youki cocktail 30 cl", "Boissons", 6, [
    ["bouteille", 1, 300],
    ["paquet de 6", 6, 1600],
  ]),
  article("jus-1l", "Jus de fruit 1 L", "Boissons", 4, [
    ["bouteille", 1, 800],
    ["paquet de 6", 6, 4500],
  ]),
  article("malte-33", "Boisson maltée 33 cl", "Boissons", 6, [
    ["bouteille", 1, 400],
    ["paquet de 6", 6, 2200],
  ]),
  article("gazeuse-15", "Eau gazeuse 1,5 L", "Boissons", 4, [
    ["bouteille", 1, 500],
  ]),
  article("riz-parfume", "Riz parfumé", "Épicerie", 10, [
    ["kg", 1, 700],
    ["sac de 25 kg", 25, 16500],
  ]),
  article("riz-brise", "Riz brisé", "Épicerie", 10, [
    ["kg", 1, 500],
    ["sac de 25 kg", 25, 11500],
  ]),
  article("sucre-poudre", "Sucre en poudre", "Épicerie", 5, [
    ["kg", 1, 650],
    ["carton de 10 kg", 10, 6000],
  ]),
  article("sucre-morceaux", "Sucre en morceaux", "Épicerie", 4, [
    ["boîte", 1, 700],
    ["carton de 10", 10, 6500],
  ]),
  article("sel", "Sel iodé", "Épicerie", 10, [
    ["sachet", 1, 200],
    ["carton de 20", 20, 3600],
  ]),
  article("tomate-70", "Concentré de tomate 70 g", "Épicerie", 12, [
    ["boîte", 1, 200],
    ["carton de 24", 24, 4200],
  ]),
  article("tomate-400", "Concentré de tomate 400 g", "Épicerie", 6, [
    ["boîte", 1, 550],
  ]),
  article("pates", "Pâtes alimentaires", "Épicerie", 8, [
    ["paquet", 1, 400],
    ["carton de 20", 20, 7200],
  ]),
  article("spaghetti", "Spaghetti", "Épicerie", 8, [
    ["paquet", 1, 450],
    ["carton de 20", 20, 8200],
  ]),
  article("maggi", "Cube Maggi", "Épicerie", 24, [
    ["pièce", 1, 25],
    ["boîte de 48", 48, 1100],
  ]),
  article("sardines", "Sardines à l'huile", "Épicerie", 6, [
    ["boîte", 1, 450],
    ["pack de 6", 6, 2500],
  ]),
  article("lait-concentre", "Lait concentré sucré", "Épicerie", 6, [
    ["boîte", 1, 500],
  ]),
  article("farine", "Farine de blé", "Épicerie", 5, [
    ["kg", 1, 600],
    ["sac de 5 kg", 5, 2800],
  ]),
  article("mayonnaise", "Mayonnaise", "Épicerie", 3, [
    ["pot", 1, 1200],
  ]),
  article("vinaigre", "Vinaigre", "Épicerie", 3, [
    ["bouteille", 1, 500],
  ]),
  article("haricots", "Haricots", "Épicerie", 5, [
    ["kg", 1, 900],
  ]),
  article("mais", "Maïs en grains", "Épicerie", 5, [
    ["kg", 1, 400],
    ["sac de 5 kg", 5, 1800],
  ]),
  article("ketchup", "Ketchup", "Épicerie", 3, [
    ["flacon", 1, 800],
  ]),
  article("moutarde", "Moutarde", "Épicerie", 3, [
    ["pot", 1, 700],
  ]),
  article("nescafe", "Café Nescafé", "Épicerie", 10, [
    ["sachet", 1, 100],
    ["boîte de 20", 20, 1800],
  ]),
  article("the", "Thé en sachet", "Épicerie", 10, [
    ["sachet", 1, 50],
    ["boîte de 25", 25, 1000],
  ]),
  article("huile-vegetale", "Huile végétale", "Huiles & condiments", 2, [
    ["bouteille 1 L", 1, 1500],
    ["bidon 5 L", 5, 7000],
  ]),
  article("huile-palme", "Huile de palme", "Huiles & condiments", 2, [
    ["bouteille 1 L", 1, 1800],
    ["bidon 5 L", 5, 8500],
  ]),
  article("yaourt-nature", "Yaourt nature", "Produits laitiers", 8, [
    ["pot", 1, 250],
    ["pack de 4", 4, 900],
  ]),
  article("yaourt-arome", "Yaourt aromatisé", "Produits laitiers", 8, [
    ["pot", 1, 300],
    ["pack de 4", 4, 1100],
  ]),
  article("lait-poudre", "Lait en poudre", "Produits laitiers", 4, [
    ["sachet 500 g", 1, 2500],
    ["boîte 2,5 kg", 5, 11000],
  ]),
  article("lait-caille", "Lait caillé", "Produits laitiers", 6, [
    ["pot", 1, 400],
  ]),
  article("biscuits-sables", "Biscuits sablés", "Sucreries", 6, [
    ["paquet", 1, 300],
    ["carton de 12", 12, 3200],
  ]),
  article("biscuits-choco", "Biscuits chocolat", "Sucreries", 6, [
    ["paquet", 1, 350],
  ]),
  article("bonbons", "Bonbons", "Sucreries", 20, [
    ["pièce", 1, 25],
    ["sachet de 20", 20, 400],
  ]),
  article("chocolat", "Chocolat tablette", "Sucreries", 6, [
    ["tablette", 1, 500],
  ]),
  article("chewing", "Chewing-gum", "Sucreries", 10, [
    ["pièce", 1, 100],
    ["paquet de 10", 10, 800],
  ]),
  article("savon-menage", "Savon de ménage", "Hygiène", 6, [
    ["pièce", 1, 250],
    ["paquet de 6", 6, 1400],
  ]),
  article("savon-toilette", "Savon de toilette", "Hygiène", 6, [
    ["pièce", 1, 300],
    ["paquet de 6", 6, 1600],
  ]),
  article("lessive", "Poudre de lessive", "Hygiène", 6, [
    ["sachet", 1, 500],
    ["carton de 12", 12, 5400],
  ]),
  article("javel", "Eau de javel", "Hygiène", 3, [
    ["bouteille", 1, 400],
  ]),
  article("papier", "Papier hygiénique", "Hygiène", 8, [
    ["rouleau", 1, 300],
    ["paquet de 8", 8, 2000],
  ]),
  article("dentifrice", "Dentifrice", "Hygiène", 4, [
    ["tube", 1, 800],
  ]),
  article("brosse", "Brosse à dents", "Hygiène", 4, [
    ["pièce", 1, 400],
  ]),
  article("serviettes", "Serviettes hygiéniques", "Hygiène", 4, [
    ["paquet", 1, 700],
  ]),
  article("allumettes", "Allumettes", "Autre", 5, [
    ["boîte", 1, 100],
    ["paquet de 10", 10, 800],
  ]),
  article("bougies", "Bougies", "Autre", 6, [
    ["pièce", 1, 100],
    ["paquet de 6", 6, 500],
  ]),
  article("oeufs", "Œufs", "Autre", 12, [
    ["pièce", 1, 100],
    ["plateau de 30", 30, 2800],
  ]),
  article("piles", "Piles AA", "Autre", 4, [
    ["pièce", 1, 200],
    ["blister de 4", 4, 700],
  ]),
];
