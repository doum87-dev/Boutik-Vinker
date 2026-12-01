# Boutik-Vinker

Caisse et stock pour une supérette, pensée pour Abidjan. L'application tourne sur téléphone et sur ordinateur. Elle enregistre les ventes **même quand le réseau coupe**, puis les envoie dans une base PostgreSQL, via un petit serveur de synchronisation, dès que la connexion revient.

Les montants sont en francs CFA, des entiers, avec un espace entre les milliers : `12 500 F CFA`. Tous les textes de l'interface sont en français.

![Tableau de bord sur ordinateur](docs/screenshots/dashboard-desktop.png)

![Vente sur téléphone](docs/screenshots/vente-mobile.png)

## Ce que fait l'application

- **Produits.** Nom, catégorie, code-barres facultatif, seuil d'alerte. Plusieurs unités par produit, avec un facteur de conversion : bouteille (×1) et paquet de 6 (×6), ou kilogramme et sac de 25 kg. Chaque unité a son prix de vente.
- **Stock.** La quantité est gardée dans l'unité de base. Une vente en paquet retire automatiquement le bon nombre de bouteilles.
- **Ventes.** Scan du code-barres avec la caméra du téléphone, ou choix dans une liste (articles sans code, vente au détail, sacs). Unité, quantité, et mode de paiement : Espèces, Orange Money, MTN MoMo, Moov Money, Wave. Le vendeur est enregistré. On ne peut pas vendre plus que le stock connu sur cet appareil.
- **Réapprovisionnement.** Fournisseur, quantité, unité, prix d'achat, date, et date de péremption si le produit se périme. Le stock et le coût moyen sont mis à jour.
- **Annulation de vente et remise.** Réservées au **gérant**, sur un appareil gérant (le serveur refuse les deux à une caisse). Le gérant annule un ticket depuis l'accueil ou l'**Historique des ventes** (menu Plus), avec un motif obligatoire, et choisit de remettre ou non les produits en stock. La vente reste dans le journal, marquée « Annulée » : elle ne compte plus dans le chiffre d'affaires, le bénéfice, les classements, le pointage de fin de journée ni le crédit du client, et le stock revient au coût moyen d'origine. Une annulation est refusée si le client a déjà remboursé plus que le crédit restant. Une **remise sur ticket** (montant entier en francs CFA, strictement inférieur au total, motif obligatoire) se saisit dans le panier ; elle est répartie sur les lignes, donc chiffre d'affaires et bénéfice sont nets de remise. Annulations et remises sont tracées avec leur auteur dans Rapports → Journal (filtres « Annulations » et « Remises »).
- **Crédit client.** Présent, mais **désactivé par défaut**. Le gérant l'active dans les réglages. On suit alors l'ardoise et les remboursements de chaque client.
- **Tableau de bord.** Chiffre d'affaires et bénéfice du jour, de la semaine (lundi–dimanche) et du mois, à l'heure d'Abidjan. Meilleures ventes, stock bas, produits proches de la péremption, total par mode de paiement pour le comptage du soir, ventes par vendeur.
- **Équipe.** Un gérant voit les coûts, le bénéfice, le stock et les réglages. Chaque vendeur a un code à 4 chiffres et voit sa caisse, pas les marges.

## Hors ligne

L'application est une PWA. Le service worker met en cache l'écran (on peut l'installer et l'ouvrir sans réseau). Les données vivent dans IndexedDB, sur l'appareil.

Chaque action (produit, entrée, vente, remboursement, vendeur, réglage) est une opération avec un identifiant unique. Elle est appliquée tout de suite en local et posée dans une file d'attente. Quand le réseau est là, la file est envoyée au serveur de synchronisation. Le serveur prend un verrou Postgres pour que deux caisses n'écrivent pas en même temps, et ignore une opération déjà reçue : un renvoi après une coupure ne double pas une vente.

Un deuxième téléphone rejoint la boutique avec une invitation du gérant (Réglages → Synchronisation et appareils → Inviter un appareil). Il récupère l'historique et peut encaisser hors ligne à son tour.

Le stock affiché est recalculé en rejouant le journal, dans l'ordre de la date puis de l'identifiant. Deux appareils qui vendent hors ligne le même dernier paquet enregistrent tous les deux la vente. Au moment de la synchro, le stock peut devenir négatif : c'est le signal pour le gérant de vérifier le rayon. Sur un seul appareil, la vente au-delà du stock est refusée.

### Synchronisation par lots

Le serveur rend le journal **par lots de 500 opérations** (`hasMore` indique qu'il en reste) et l'application enchaîne les lots jusqu'à avoir tout reçu, puis recalcule une seule fois. Une caisse neuve rattrape ainsi un long historique en plusieurs petites réponses, avec « Synchro… N reçues » dans l'en-tête, et une coupure en route reprend au dernier lot reçu. Mesure : 30 000 opérations en 60 lots, environ 3 s en local (sans le temps du réseau).

### Sauvegarde quand il n'y a pas de serveur

Sans serveur, tout est dans le navigateur de l'appareil, et le stockage persistant que l'application demande n'est pas une sauvegarde : un téléphone perdu, cassé ou vidé emporte la boutique. Un appareil sans serveur est donc rappelé à l'ordre chaque semaine.

- **Le fichier.** Une sauvegarde est le journal complet en un fichier JSON (`boutik-sauvegarde-…json`) : tout le reste (stock, ventes, coûts, vendeurs) s'en recalcule. Il contient les prix d'achat et les codes protégés des vendeurs : gardez-le en lieu sûr.
- **Chaque semaine.** Un bandeau « Pensez à sauvegarder » apparaît 7 jours après la dernière sauvegarde (ou après la première ouverture). Un clic télécharge le fichier ; « Plus tard » repousse le rappel d'un jour. Les appareils connectés à un serveur n'ont pas ce bandeau.
- **Automatique, quand le navigateur le permet.** Dans Réglages → Sauvegarde et restauration, sur Chrome ou Edge d'un ordinateur, « Choisir un dossier de sauvegarde » (idéalement un dossier synchronisé Drive ou OneDrive, ou une clé USB) permet d'écrire le fichier tout seul chaque semaine. Un navigateur ne garde pas toujours l'autorisation entre deux visites : si elle a expiré, le bandeau demande un clic. Sur téléphone et dans Safari, il n'y a pas de dossier : c'est un téléchargement à ranger soi-même.
- **Restaurer.** Réglages → « Restaurer une sauvegarde », ou directement sur l'écran de démarrage d'un appareil neuf. Le fichier est vérifié en entier avant d'écrire quoi que ce soit, son contenu est affiché, et seul ce qui manque à l'appareil est ajouté : restaurer deux fois, ou restaurer un vieux fichier sur un appareil qui a continué à vendre, ne duplique ni ne retire rien. « Effacer les données de cet appareil » rappelle la date de la dernière sauvegarde avant d'agir.
- **Ou connectez un serveur** dès le début : la boutique est alors copiée en continu et sauvegardée chaque jour.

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
| Awa Koné | Gérante | 482915 |
| Kouamé Yao | Vendeur | 736204 |

Sans adresse de serveur, tout reste sur l'appareil. Le bandeau indique « Sur cet appareil ».

### Tests

```bash
npm test
npx playwright install chromium
npm run test:e2e
```

Vitest couvre les conversions d'unités, le stock (y compris le sac de 25 kg et les lots au plus proche de la péremption), le CUMP et le bénéfice, et la file de synchro (pas de doublon, deux caisses hors ligne qui convergent, survie de la file dans IndexedDB). Les tests du serveur Postgres (`server/journal.test.ts`) tournent seulement si `TEST_DATABASE_URL` pointe vers une base jetable, qu'ils vident :

```bash
TEST_DATABASE_URL=postgresql://utilisateur:motdepasse@localhost:5432/base_de_test npm test
```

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

## Serveur PostgreSQL

Le journal partagé est la table `operations` d'une base PostgreSQL. Les caisses n'y accèdent pas directement : elles parlent au serveur Node du dossier [`server/`](server/), qui tourne sur le PC où est installé Postgres.

1. Créer le compte et la base (une fois, avec le mot de passe du superutilisateur `postgres`) :
   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -v pw=MOT_DE_PASSE_BOUTIK -f server/setup.sql
   ```
2. Copier `server/.env.example` en `server/.env`. Remplir `DATABASE_URL` avec le mot de passe choisi.
3. Lancer le serveur : `npm run server`. Il crée la table au premier démarrage et écoute sur le port 8787.
4. Rendre le serveur joignable en **HTTPS** depuis les caisses (voir ci-dessous).
5. Inscrire le premier appareil gérant : `npm run server:invite -- owner` affiche un code à usage unique (valable 10 minutes). Ouvrir `https://ADRESSE_APP/?serveur=https://ADRESSE_PUBLIQUE&invite=CODE` sur cet appareil, ou saisir l'adresse et le code dans « Rejoindre une boutique » / Réglages.

L'application est servie en HTTPS. Un navigateur refuse donc d'appeler une adresse `http://`, et le port 5432 de Postgres n'est pas une adresse web. Il faut un tunnel HTTPS vers `http://localhost:8787`, par exemple Cloudflare Tunnel (avec un nom de domaine), ngrok (un domaine fixe gratuit) ou Tailscale Funnel. Évitez les tunnels dont l'adresse change à chaque démarrage : il faudrait la recoller sur chaque caisse.

Le PC doit rester allumé, connecté, avec le serveur lancé. S'il est éteint, les caisses continuent d'encaisser et gardent les ventes en attente jusqu'à son retour.

### Mise en ligne sur un vrai serveur (AWS)

Le dossier [`deploy/`](deploy/) contient tout pour héberger l'application, le serveur de synchronisation et PostgreSQL sur **une seule petite machine en HTTPS, avec un nom de domaine fixe** (Docker Compose + Caddy). Le guide pas à pas est dans [`deploy/AWS.md`](deploy/AWS.md) : compte et alerte de dépense, machine EC2, domaine, premier déploiement avec `deploy\push.ps1`, sauvegardes copiées dans S3, mises à jour. Ces fichiers n'ont pas encore été exécutés sur un serveur : le guide indique ce qui reste à vérifier.

### Sauvegardes

Le serveur sauvegarde **toute la base** (toutes les boutiques) une fois par jour avec `pg_dump`, dans le dossier `backups/` (ou `BACKUP_DIR`), en gardant les 14 dernières (`BACKUP_KEEP`). Chaque fichier est relu juste après sa création pour vérifier qu'il est exploitable. Si le PC était éteint à l'heure prévue, la sauvegarde manquée est faite au redémarrage. La tour de contrôle (vue *Serveur*) liste les sauvegardes, permet d'en lancer une et alerte s'il n'y en a pas depuis plus de 26 h ou si la dernière a échoué.

- Mettez `BACKUP_DIR` sur **un autre disque ou un dossier synchronisé** (OneDrive, Google Drive) : une sauvegarde sur le même disque ne protège pas d'une panne du disque.
- Les fichiers contiennent les données des boutiques : ne les partagez pas. Le dossier `backups/` est ignoré par git.
- **Restaurer** (arrêtez le serveur d'abord ; cela remplace le contenu actuel de la base) :

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" --clean --if-exists --no-owner -h localhost -U boutik -d boutik_vinker backups\boutik-AAAAMMJJ-HHMMSS.dump
```

- **Vérifier** un fichier sans rien modifier : `pg_restore.exe --list backups\boutik-….dump` affiche les tables qu'il contient.
- Faites une restauration d'essai (sur une base de test) au moins une fois : une sauvegarde jamais restaurée n'est pas prouvée.

### Alertes sur votre téléphone

Le serveur surveille tout seul (toutes les 5 minutes) les alertes de la tour de contrôle : boutique sans gérant actif, jamais connectée, sans activité depuis 7 jours, sauvegarde manquante ou en échec. Il vous écrit quand l'une apparaît, vous la rappelle toutes les 24 h tant qu'elle dure, et vous dit quand elle est résolue. Les alertes d'information (boutique suspendue, appareils dormants) ne sont pas envoyées.

**Rien n'est envoyé tant que vous n'avez pas configuré un canal dans `server/.env`.** Le message contient le nom de la boutique et la nature du problème, jamais de ventes, de clients ni de codes PIN. Il transite par le service que vous choisissez.

- **WhatsApp avec CallMeBot** (gratuit, sur votre propre numéro). Suivez la procédure d'activation sur callmebot.com (vous envoyez un message d'activation au robot, il vous répond avec une clé), puis renseignez :
  ```
  CALLMEBOT_PHONE=+225XXXXXXXXXX
  CALLMEBOT_APIKEY=la-cle-recue
  ```
  CallMeBot est un service tiers non officiel de WhatsApp : adapté à un usage personnel, pas garanti dans la durée.
- **Autre service** (Twilio, n8n, Make, ntfy…) : `ALERT_WEBHOOK_URL` reçoit un POST JSON `{ text, at, alerts: [{ level, shop, text }] }`, avec `ALERT_WEBHOOK_TOKEN` en en-tête `Authorization: Bearer …` si défini.
- **Heures calmes** (facultatif) : `ALERT_QUIET_FROM=22` et `ALERT_QUIET_TO=7` retardent les messages entre 22 h et 7 h.
- `ALERTS_AUTO=0` coupe la surveillance.

Après modification de `server/.env`, redémarrez le serveur, puis ouvrez *Réglages* dans la console et touchez « Envoyer un message de test ».

### Adresses des liens d'invitation

Les liens d'invitation doivent contenir des adresses que les téléphones peuvent ouvrir. Dites au serveur lesquelles (sans redémarrage) :

```powershell
npm run server:public -- https://ADRESSE_APP https://ADRESSE_SERVEUR
```

Le serveur les transmet à l'app, qui les utilise pour tous les liens (page Vendeurs, Appareils, console d'administration). Avec un tunnel gratuit, refaites cette commande à chaque nouveau démarrage du tunnel. Sans elle, les liens prennent l'adresse de la page ouverte et un avertissement s'affiche s'ils pointent vers `localhost`. Les adresses sont aussi lisibles dans `APP_URL` et `PUBLIC_SERVER_URL` de `server/.env`.

### Plusieurs boutiques

Un même serveur peut héberger plusieurs boutiques **isolées** : chacune a ses appareils, ses invitations et son journal, et ne voit jamais les données des autres. Les données existantes forment la « Boutique principale ».

- **Tour de contrôle** : ouvrir `http://localhost:8787/admin` (ou l'adresse publique du serveur suivie de `/admin`) et saisir la clé `ADMIN_KEY` de `server/.env`. Un menu sépare deux parties.
  - **Monitoring** : *Vue d'ensemble* (compteurs, alertes, activité des 14 derniers jours, état des boutiques) et *Serveur* (latence et taille de la base, mémoire, trafic par adresse, erreurs récentes).
  - **Gestion** : *Boutiques* (créer, gérer, suspendre, supprimer), *Utilisateurs* (droits de tous les utilisateurs, avec filtres), *Appareils* (en ligne, dormants, retirés), *Invitations* (créer, annuler), *Journal* (toutes les actions d'administration) et *Réglages* (adresses publiques des liens).
  - La console ne montre jamais de montants de vente, de produits, de clients ni de codes PIN. Sans `ADMIN_KEY`, elle est fermée.
- En ligne de commande (équivalent) : `npm run server:shop -- "Nom de la boutique"`. La commande affiche un code d'invitation gérant, à utiliser dans le lien `https://ADRESSE_APP/?serveur=https://ADRESSE_PUBLIQUE&invite=CODE`. Le premier gérant crée ensuite son compte sur l'écran qui s'ouvre.
- Lister les boutiques : `npm run server:shop`.
- Inviter un gérant ou une caisse dans une boutique précise depuis la console : `npm run server:invite -- owner IDENTIFIANT_BOUTIQUE`.

### Appareils et invitations

Aucun secret durable ne se trouve dans un lien. Le gérant crée une invitation : un code à usage unique, valable 10 minutes. Le nouvel appareil l'échange contre sa propre clé, que le serveur ne conserve que sous forme de hachage. Un lien d'invitation ressemble à `https://ADRESSE_APP/?serveur=https://ADRESSE_PUBLIQUE&invite=CODE` ; l'application retire ces paramètres de la barre d'adresse après lecture.

- **Appareil gérant** : peut tout modifier (produits, stock, vendeurs, réglages) et inviter ou retirer des appareils.
- **Caisse** : encaisse (ventes, remboursements, clients). Le serveur refuse les modifications de la boutique envoyées par une caisse.
- **Retrait** : Réglages → Appareils connectés → Retirer. L'appareil perd l'accès à la prochaine synchronisation ; ses données locales restent sur lui.
- **Plusieurs gérants** possibles par boutique (page Vendeurs → rôle « Gérant »). Le serveur refuse seulement de rétrograder le dernier gérant.
- Essais limités par adresse (inscription et synchronisation) pour freiner la devinette de codes.

### Ce que les rôles protègent vraiment

Les rôles ne sont pas qu'un affichage : chaque appareil garde le journal dans son navigateur, donc ce qu'on lui envoie, un curieux peut le lire.

- **Une caisse ne reçoit pas les prix d'achat.** Le serveur retire des opérations envoyées à un appareil « caisse » les prix d'achat saisis après coup (`stock.cost`) et le prix d'achat de chaque entrée de stock. Les marges et le coût du stock n'existent donc pas sur une caisse (le gérant les voit sur son appareil).
- **Une caisse ne reçoit pas le code des gérants.** Le gérant se connecte sur un appareil gérant ; il n'est pas proposé sur l'écran d'une caisse. Le code d'un vendeur, lui, reste nécessaire sur la caisse pour qu'il puisse se connecter sans réseau : il y arrive salé et haché (PBKDF2, 310 000 tours), jamais en clair. Un ancien code en clair n'est pas envoyé aux caisses tant qu'un appareil gérant ne l'a pas converti.
- **Codes à 6 chiffres.** Tout nouveau code a 6 chiffres (1 million de combinaisons au lieu de 10 000) et les codes évidents sont refusés (123456, 000000, 121212, 135791…). Les codes à 4 chiffres existants continuent de fonctionner ; la page Vendeurs signale ceux à changer.
- **Blocage progressif.** Après 3 erreurs de code, l'écran attend 5 secondes, puis 15 s, 30 s, 1 min, 5 min, 15 min, jusqu'à 1 heure. Le compteur est gardé dans le navigateur : recharger la page ne le remet pas à zéro. Il ralentit quelqu'un qui tape sur l'écran ; il ne protège pas contre quelqu'un qui lit les données stockées et essaie des codes ailleurs, c'est ce que la longueur du code et le hachage lent rendent coûteux.
- **Ce qui reste visible sur une caisse.** Les ventes de tous les vendeurs (montants, remises, annulations) et les prix de vente sont toujours envoyés aux caisses. Un vendeur qui lit le stockage du navigateur de sa caisse peut les lire. Ne prêtez pas un appareil gérant à un vendeur : il contient tout.
- **Politique de sécurité (Content-Security-Policy).** Le Caddyfile envoie une politique stricte pour l'application : seuls ses propres scripts s'exécutent (ni script écrit dans la page, ni `eval`), les appels réseau ne partent que vers le domaine, et la page ne peut pas être affichée dans un cadre d'un autre site. La console `/admin` reçoit sa propre politique, qui n'autorise que son script, par son empreinte. Un test e2e (`e2e/csp.spec.ts`) fait tourner l'application sous la politique du Caddyfile et échoue à la moindre violation.

### Reprendre les données de Google Sheets

Avant de passer les caisses sur le serveur, copier le journal du classeur (l'ancien script doit encore être déployé) :

```bash
npm run server:import-sheets -- "https://script.google.com/macros/s/…/exec"
```

Les numéros de séquence sont conservés : une caisse déjà synchronisée avec le classeur ne retélécharge pas tout. On peut relancer la commande sans créer de doublon. Les ventes faites hors ligne pendant le passage restent en attente sur la caisse et partent vers le serveur dès que sa nouvelle adresse est saisie.

## Installer sur le téléphone

1. Ouvrir l'adresse déployée dans Chrome (Android) ou Safari (iPhone), une fois, avec du réseau.
2. Android : menu du navigateur → « Ajouter à l'écran d'accueil » ou « Installer l'application ».
3. iPhone : bouton Partager → « Sur l'écran d'accueil ».
4. Ouvrir l'icône Boutik. Choisir son nom, saisir le code.
5. Ensuite, la caisse s'ouvre sans réseau. Les tickets partent quand le téléphone retrouve du réseau (le bandeau passe de « à envoyer » à « À jour »).

Le verrouillage demande à nouveau le code. Fermer l'onglet verrouille aussi la session.

## Changer de serveur plus tard

L'écran et le calcul du stock ne connaissent pas Postgres. Ils parlent à l'interface `SyncBackend` (`src/sync/backend.ts`) : `push` d'une liste d'opérations, `pull` depuis un numéro de séquence. Le client actuel est `src/sync/http.ts`, et le serveur `server/journal.ts`. Une autre base suffit à fournir les deux méthodes, avec les mêmes règles : identifiant d'opération unique, ordre conservé, verrou ou transaction côté serveur. Le reste de l'application ne change pas.

## Limites de cette version

- Les codes PIN sont stockés hachés et salés (PBKDF2), mais un PIN à 4 chiffres reste faible face à quelqu'un qui détient les données. Les clés d'appareil et les invitations protègent l'accès ; le PIN identifie seulement la personne devant l'écran.
- Le serveur identifie l'appareil, pas la personne : il ne sait pas quel vendeur agit. Une caisse ne peut rien modifier dans la boutique, mais un appareil gérant le peut.
- La synchro dépend du PC qui héberge Postgres : allumé, en ligne, serveur et tunnel lancés.
- Pas d'avoir, de retour marchandise, ni d'annulation de ticket.
- Changer le facteur d'une unité plus tard ne réécrit pas le stock déjà entré. L'historique d'une vente garde le facteur et le prix du moment.
- Deux ventes hors ligne du même reste peuvent laisser un stock négatif après synchro. Il faut alors compter le rayon et faire une entrée de correction.
- Le bénéfice d'un ticket peut bouger légèrement si une entrée datée d'avant ce ticket arrive d'un autre appareil.
- Le scan demande une caméra et une page en HTTPS (ou localhost). On peut toujours saisir le code ou chercher le produit.
- Le crédit est désactivé tant que le gérant ne l'active pas.
- Les périodes du tableau de bord suivent le calendrier d'Abidjan (UTC+0, sans heure d'été).
- Pas d'impression de ticket ni de plusieurs boutiques dans la même application.

## Captures

| Ordinateur | Téléphone |
| --- | --- |
| [Tableau de bord](docs/screenshots/dashboard-desktop.png) | [Tableau de bord](docs/screenshots/dashboard-mobile.png) |
| [Vente](docs/screenshots/vente-desktop.png) | [Vente](docs/screenshots/vente-mobile.png) |
