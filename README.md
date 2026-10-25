# Boutik-Vinker

Caisse et stock pour une supérette, pensée pour Abidjan. L'application tourne sur téléphone et sur ordinateur. Elle enregistre les ventes **même quand le réseau coupe**, puis les envoie dans un classeur Google Sheets dès que la connexion revient.

Les montants sont en francs CFA, des entiers, avec un espace entre les milliers : `12 500 F CFA`. Tous les textes de l'interface sont en français.

![Tableau de bord sur ordinateur](docs/screenshots/dashboard-desktop.png)

![Vente sur téléphone](docs/screenshots/vente-mobile.png)

## Ce que fait l'application

- **Produits.** Nom, catégorie, code-barres facultatif, seuil d'alerte. Plusieurs unités par produit, avec un facteur de conversion : bouteille (×1) et paquet de 6 (×6), ou kilogramme et sac de 25 kg. Chaque unité a son prix de vente.
- **Stock.** La quantité est gardée dans l'unité de base. Une vente en paquet retire automatiquement le bon nombre de bouteilles.
- **Ventes.** Scan du code-barres avec la caméra du téléphone, ou choix dans une liste (articles sans code, vente au détail, sacs). Unité, quantité, et mode de paiement : Espèces, Orange Money, MTN MoMo, Moov Money, Wave. Le vendeur est enregistré. On ne peut pas vendre plus que le stock connu sur cet appareil.
- **Réapprovisionnement.** Fournisseur, quantité, unité, prix d'achat, date, et date de péremption si le produit se périme. Le stock et le coût moyen sont mis à jour.
- **Crédit client.** Présent, mais **désactivé par défaut**. Le gérant l'active dans les réglages. On suit alors l'ardoise et les remboursements de chaque client.
- **Tableau de bord.** Chiffre d'affaires et bénéfice du jour, de la semaine (lundi–dimanche) et du mois, à l'heure d'Abidjan. Meilleures ventes, stock bas, produits proches de la péremption, total par mode de paiement pour le comptage du soir, ventes par vendeur.
- **Équipe.** Un gérant voit les coûts, le bénéfice, le stock et les réglages. Chaque vendeur a un code à 4 chiffres et voit sa caisse, pas les marges.
- **Catalogue.** Le gérant charge une liste de départ ou un fichier CSV. Les prix sont indicatifs.

## Catalogue de départ

Juste après la création de la boutique, si le rayon est vide, l'écran d'accueil propose **Charger le catalogue de départ**. Le même bouton est sur l'écran Produits, réservé au gérant.

La liste compte une cinquantaine d'articles courants d'une supérette en Côte d'Ivoire : eaux Awa et Celtiq (bouteille et paquet), biscuits, yaourt, huile végétale 1 L et bidon 5 L, riz au kilo et au sac de 25 kg, sucre, sel, savon, lessive, bonbons, lait, concentré de tomate, pâtes, cubes, café, thé, sardines, allumettes, bougies, et le reste. Tout est coché au départ. Décochez ce que vous ne vendez pas. Un article dont le nom existe déjà est ignoré, majuscules et accents compris.

Les prix de vente sont **indicatifs**, à ajuster. Il n'y a ni code-barres, ni stock, ni prix d'achat : le scan et le réapprovisionnement restent à faire. Chaque article importé est une opération normale, envoyée au classeur à la prochaine synchro. Un article jamais approvisionné n'apparaît pas dans « À surveiller ».

**Importer un CSV** lit les colonnes `nom`, `catégorie`, `code-barres`, `seuil`, `unité`, `facteur`, `prix`. Le séparateur est le point-virgule ou la virgule. Plusieurs lignes du même nom deviennent les unités d'un seul produit (la bouteille au facteur 1, le paquet au facteur 6). Un modèle est téléchargeable depuis la fenêtre d'import. **Exporter en CSV** ressort le catalogue, une ligne par unité.

![Import du catalogue de départ](docs/screenshots/catalogue-import.png)

## Hors ligne

L'application est une PWA. Le service worker met en cache l'écran (on peut l'installer et l'ouvrir sans réseau). Les données vivent dans IndexedDB, sur l'appareil.

Chaque action (produit, entrée, vente, remboursement, vendeur, réglage) est une opération avec un identifiant unique. Elle est appliquée tout de suite en local et posée dans une file d'attente. Quand le réseau est là, la file est envoyée au script Google. Le script prend un verrou (`LockService`) pour que deux caisses n'écrivent pas en même temps, et ignore une opération déjà reçue : un renvoi après une coupure ne double pas une vente.

Un deuxième téléphone peut rejoindre la boutique : dans l'écran d'accueil, « Rejoindre une boutique », ou en ouvrant l'adresse avec `?script=` suivi de l'URL du script. Il récupère l'historique et peut encaisser hors ligne à son tour.

Le stock affiché est recalculé en rejouant le journal, dans l'ordre de la date puis de l'identifiant. Deux appareils qui vendent hors ligne le même dernier paquet enregistrent tous les deux la vente. Au moment de la synchro, le stock peut devenir négatif : c'est le signal pour le gérant de vérifier le rayon. Sur un seul appareil, la vente au-delà du stock est refusée.

## Coût et bénéfice

Le bénéfice utilise le **coût unitaire moyen pondéré** (CUMP), calculé sur l'unité de base.

À chaque entrée de stock :

- si le stock est nul ou négatif, le CUMP devient le coût de cette entrée ;
- sinon : `(stock × CUMP + valeur de l'entrée) / (stock + quantité entrée)`.

Une vente ne change pas le CUMP. Le coût du ticket est figé au CUMP du moment, arrondi au franc le plus proche. Le bénéfice est le prix de vente moins ce coût.

Exemple :

1. Achat de 10 bouteilles à 200 F. Stock 10, CUMP 200 F.
2. Vente de 4 bouteilles à 400 F. Coût 800 F, bénéfice 800 F. Stock 6, CUMP toujours 200 F.
3. Achat de 10 bouteilles à 260 F. CUMP = (6 × 200 + 10 × 260) / 16 = 237,50 F.
4. Vente de 2 bouteilles à 400 F. Coût arrondi 475 F, bénéfice 325 F.

Si une entrée plus ancienne arrive d'un autre appareil après une vente, le journal est rejoué et le bénéfice de cette vente peut être ajusté. C'est le même calcul pour tout le monde.

## Lancer en local

Il faut Node.js 20 ou plus.

```bash
npm install
npm run dev
```

Ouvrir http://127.0.0.1:5173 . Au premier lancement, créer la boutique (nom, votre nom, code à 4 chiffres) ou charger l'exemple.

L'exemple est la Supérette Akwaba :

| Personne | Rôle | Code |
| --- | --- | --- |
| Awa Koné | Gérante | 1234 |
| Kouamé Yao | Vendeur | 5678 |

Sans URL de script, tout reste sur l'appareil. Le bandeau indique « Sur cet appareil ».

### Tests

```bash
npm test
npx playwright install chromium
npm run test:e2e
```

Vitest couvre les conversions d'unités, le stock (y compris le sac de 25 kg et les lots au plus proche de la péremption), le CUMP et le bénéfice, et la file de synchro (pas de doublon, deux caisses hors ligne qui convergent, survie de la file dans IndexedDB).

Playwright couvre : créer un produit, entrer du stock, vendre depuis la liste, refuser une vente au-delà du stock, vérifier le chiffre d'affaires et le bénéfice du jour, puis rouvrir l'application hors ligne une fois le service worker installé.

```bash
SHOTS=1 npm run test:e2e
```

régénère les captures dans `docs/screenshots/`.

## Déployer

Le routeur utilise le hash (`/#/vente`), donc l'application se sert d'un hébergement de fichiers statiques, sans redirection particulière. `npm run build` produit le dossier `dist/`.

### Vercel

1. Importer le dépôt.
2. Framework : Vite. Dossier de sortie : `dist`. Commande de build : `npm run build`.
3. Déployer. Le fichier `vercel.json` renvoie les chemins inconnus vers `index.html`.

### GitHub Pages

1. Dans les réglages du dépôt, Pages : déployer depuis une GitHub Action, ou publier le contenu de `dist/`.
2. Les chemins des fichiers sont relatifs (`base: "./"`), ce qui marche sur une adresse du type `https://utilisateur.github.io/boutik-vinker/`.
3. Ouvrir cette adresse sur le téléphone des vendeurs.

Après un déploiement, recharger une fois en ligne pour que le service worker prenne la nouvelle version. Les données IndexedDB ne sont pas effacées par une mise à jour de l'écran.

## Google Sheets et Apps Script

Le classeur est le journal partagé. Le code du script est dans [`apps-script/Code.gs`](apps-script/Code.gs). Le fichier [`apps-script/appsscript.json`](apps-script/appsscript.json) fixe le fuseau `Africa/Abidjan` et l'accès anonyme du web app.

1. Créer un classeur Google vide, par exemple « Boutik Akwaba ».
2. Extensions → Apps Script.
3. Effacer le code proposé et coller le contenu de `Code.gs`.
4. Réglages du projet (engrenage) → cocher « Afficher le fichier manifeste appsscript.json », puis coller le contenu de `appsscript.json`.
5. Dans l'éditeur, choisir la fonction `setup` et l'exécuter. Autoriser le script à modifier le classeur. Cela crée la feuille `Operations` et les vues (Produits, Ventes, Entrees, Clients, Reglements, Vendeurs, Reglages). Le menu **Boutik-Vinker** du classeur permet de recommencer ou de reconstruire les vues.
6. Déployer → Nouveau déploiement → type **Application Web**.
   - Exécuter en tant que : **Moi**.
   - Qui a accès : **Tout le monde** (Anyone). L'application n'envoie pas de compte Google ; l'URL doit répondre sans connexion.
7. Copier l'URL qui se termine par `/exec` (pas `/dev`).
8. Dans l'application, Réglages → coller cette URL → Enregistrer → Synchroniser maintenant.

Le classeur reçoit les opérations. Une vente déjà envoyée (même identifiant) est ignorée. Les feuilles Produits, Ventes, etc. sont des vues recalculées pour lire le classeur sans ouvrir l'application. La feuille `Operations` est la source. Après une modification du script, il faut **un nouveau déploiement** (ou une nouvelle version du déploiement) : l'ancienne URL ne prend pas le code tout seul.

On peut aussi donner l'adresse de l'application suivie de `?script=` et de l'URL encodée. Le téléphone enregistre le script et télécharge la boutique.

Partagez le classeur seulement avec le gérant. Il contient les codes PIN en clair, et l'URL du script est un secret : quiconque l'a peut lire et écrire le journal.

## Installer sur le téléphone

1. Ouvrir l'adresse déployée dans Chrome (Android) ou Safari (iPhone), une fois, avec du réseau.
2. Android : menu du navigateur → « Ajouter à l'écran d'accueil » ou « Installer l'application ».
3. iPhone : bouton Partager → « Sur l'écran d'accueil ».
4. Ouvrir l'icône Boutik. Choisir son nom, saisir le code.
5. Ensuite, la caisse s'ouvre sans réseau. Les tickets partent quand le téléphone retrouve du réseau (le bandeau passe de « à envoyer » à « À jour »).

Le verrouillage demande à nouveau le code. Fermer l'onglet verrouille aussi la session.

## Remplacer Google Sheets plus tard

L'écran et le calcul du stock ne connaissent pas Google. Ils parlent à l'interface `SyncBackend` (`src/sync/backend.ts`) : `push` d'une liste d'opérations, `pull` depuis un numéro de séquence. L'implémentation actuelle est `src/sync/appsScript.ts`. Une base Supabase (ou une autre) suffit à fournir les deux méthodes, avec les mêmes règles : identifiant d'opération unique, ordre conservé, verrou ou transaction côté serveur. Le reste de l'application ne change pas.

## Limites de cette version

- Les codes PIN sont stockés en clair dans IndexedDB et dans le classeur. Ce n'est pas un compte en ligne : c'est un code de caisse partagée.
- L'URL du script est le seul secret d'accès au classeur. Il n'y a pas de compte par personne côté Google.
- Pas d'avoir, de retour marchandise, ni d'annulation de ticket.
- Changer le facteur d'une unité plus tard ne réécrit pas le stock déjà entré. L'historique d'une vente garde le facteur et le prix du moment.
- Deux ventes hors ligne du même reste peuvent laisser un stock négatif après synchro. Il faut alors compter le rayon et faire une entrée de correction.
- Le bénéfice d'un ticket peut bouger légèrement si une entrée datée d'avant ce ticket arrive d'un autre appareil.
- Le scan demande une caméra et une page en HTTPS (ou localhost). On peut toujours saisir le code ou chercher le produit.
- Le crédit est désactivé tant que le gérant ne l'active pas.
- Les quotas et le temps de réponse de Google Apps Script limitent le rythme de synchro. Un très gros historique peut dépasser la taille de réponse du script.
- Les périodes du tableau de bord suivent le calendrier d'Abidjan (UTC+0, sans heure d'été).
- Pas d'impression de ticket ni de plusieurs boutiques dans la même application.

## Captures

| Ordinateur | Téléphone |
| --- | --- |
| [Tableau de bord](docs/screenshots/dashboard-desktop.png) | [Tableau de bord](docs/screenshots/dashboard-mobile.png) |
| [Vente](docs/screenshots/vente-desktop.png) | [Vente](docs/screenshots/vente-mobile.png) |
| [Catalogue de départ](docs/screenshots/catalogue-import.png) | |
