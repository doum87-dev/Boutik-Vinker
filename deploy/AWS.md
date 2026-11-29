# Déployer Boutik-Vinker sur AWS

Un seul petit serveur (une instance EC2) fait tourner la base PostgreSQL, le serveur de synchronisation et l'application, derrière **un seul nom de domaine en HTTPS**. Les adresses ne changent plus, contrairement au tunnel gratuit.

> **État de ces fichiers** : écrits et vérifiés pour la syntaxe et la cohérence des routes, mais **jamais exécutés** (pas de Docker sur le PC de développement). Le premier déploiement est donc aussi un test : gardez les journaux sous la main (étape 12) et ne basculez vos boutiques réelles qu'après avoir vérifié l'étape 7.

## Ce qu'il faut avant de commencer

- Un **compte AWS** (nouveau : voir l'offre gratuite en vigueur sur aws.amazon.com/free). Une carte bancaire acceptant les paiements internationaux en ligne peut être demandée.
- Un **nom de domaine**, ou un sous-domaine, dont vous pouvez modifier les enregistrements DNS. Le HTTPS en dépend.
- Votre PC avec **Git** et le client **OpenSSH** (présents sur Windows 10 et 11), et le projet commité.

Ce que vous allez payer après la période gratuite n'est **pas vérifié ici** : regardez l'estimation dans la console avant de lancer quoi que ce soit.

## 1. Compte et alerte de dépense (à ne pas sauter)

1. Créez le compte AWS et activez la double authentification sur le compte principal.
2. Console → **Billing and Cost Management** → **Budgets** → créez un budget de coût **mensuel de quelques euros** avec une alerte par e-mail à 80 %. Cela évite les mauvaises surprises quand la gratuité se termine.

## 2. Région

Choisissez la région en haut à droite de la console. Pour Abidjan, une région en Afrique du Sud (Le Cap) ou à Paris est la plus proche ; vérifiez dans la console que votre offre gratuite s'y applique et que le type de machine voulu y est proposé.

## 3. Lancer l'instance

Console → **EC2** → **Launch instance** :

- **Image** : Ubuntu Server 24.04 LTS.
- **Type** : un type marqué « éligible à l'offre gratuite » par la console. **2 Go de RAM ou plus est recommandé** ; avec 1 Go, ça tourne grâce à la mémoire d'appoint (swap) ajoutée à l'étape 6, mais la construction de l'application est lente.
- **Paire de clés** : créez-en une, téléchargez le fichier `.pem` et gardez-le précieusement (pas dans le projet, jamais sur git).
- **Stockage** : 20 à 30 Go.
- **Groupe de sécurité** (pare-feu) :
  - SSH (22) : **seulement depuis « My IP »**.
  - HTTP (80) et HTTPS (443) : depuis partout (Anywhere).
  - **Ne jamais ouvrir 5432** (la base) ni 8787 (le serveur) : ils ne sont accessibles qu'à l'intérieur de Docker.

## 4. Adresse IP fixe

EC2 → **Elastic IPs** → *Allocate*, puis *Associate* à votre instance. Sans cela, l'adresse change si la machine redémarre et le domaine ne pointe plus au bon endroit. Vérifiez dans la console si l'adresse IP publique est facturée dans votre offre.

## 5. Nom de domaine

Chez votre fournisseur de domaine, créez un enregistrement **A** : `caisse.exemple.com` → l'adresse IP fixe. Contrôlez sur votre PC :

```powershell
nslookup caisse.exemple.com
```

La réponse doit donner votre adresse IP. La propagation peut prendre de quelques minutes à quelques heures.

## 6. Préparer le serveur (une fois)

Depuis votre PC, dans le dossier du projet (remplacez la clé et l'adresse) :

```powershell
scp -i C:\chemin\cle-aws.pem deploy\setup-server.sh ubuntu@ADRESSE_IP:/tmp/
ssh -i C:\chemin\cle-aws.pem ubuntu@ADRESSE_IP "sed -i 's/\r$//' /tmp/setup-server.sh && sudo bash /tmp/setup-server.sh"
```

(Le `sed` retire d'éventuelles fins de ligne Windows du script ; sans lui, un script copié depuis Windows peut échouer avec une erreur de type `\r`.)

Le script ajoute 2 Go de mémoire d'appoint, installe Docker et les mises à jour de sécurité automatiques.

Créez ensuite la configuration **sur le serveur** (vos secrets ne passent jamais par git) :

```powershell
ssh -i C:\chemin\cle-aws.pem ubuntu@ADRESSE_IP
```

```bash
mkdir -p ~/boutik-vinker/deploy
cd ~/boutik-vinker/deploy
echo "DB_PASSWORD=$(openssl rand -hex 24)"                 >  .env
echo "ADMIN_KEY=$(openssl rand -base64 24 | tr -d '/+=')"  >> .env
echo "DOMAIN=caisse.exemple.com"                           >> .env
echo "BACKUP_KEEP=14"                                      >> .env
cat .env      # NOTEZ la ligne ADMIN_KEY : c'est la clé de la console /admin
exit
```

(`deploy/.env.example` liste toutes les options : alertes WhatsApp, sauvegardes S3.)

## 7. Premier déploiement

Depuis votre PC, projet commité :

```powershell
.\deploy\push.ps1 -Server ubuntu@ADRESSE_IP -Key C:\chemin\cle-aws.pem
```

La construction prend quelques minutes (davantage sur une petite machine). Puis :

- `https://caisse.exemple.com` ouvre l'application. Le certificat HTTPS est obtenu automatiquement au premier accès ; si le navigateur se plaint, attendez une minute.
- `https://caisse.exemple.com/admin` ouvre la **tour de contrôle** : saisissez l'`ADMIN_KEY`. Dans *Serveur*, la base doit répondre en quelques millisecondes ; dans *Réglages*, les deux adresses publiques doivent déjà être `https://caisse.exemple.com`.

## 8. Créer la première boutique

Dans la console → **Boutiques** → *Créer* → envoyez le lien d'invitation au gérant par WhatsApp. Il l'ouvre sur son téléphone et crée son compte.

## 9. Reprendre les données de votre PC (facultatif)

Les appareils déjà installés pointent vers l'**ancien** serveur (le tunnel) : il faudra leur envoyer une nouvelle invitation. Le plus simple est donc de repartir d'une boutique vide. Si vous voulez quand même reprendre l'historique :

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" --format=custom --no-owner -h localhost -U boutik -d boutik_vinker -f boutik-pc.dump
scp -i C:\chemin\cle-aws.pem boutik-pc.dump ubuntu@ADRESSE_IP:/tmp/
```

Puis sur le serveur, dans `~/boutik-vinker/deploy` :

```bash
docker compose stop server
docker compose exec -T db pg_restore --clean --if-exists --no-owner -U boutik -d boutik_vinker < /tmp/boutik-pc.dump
docker compose start server
rm /tmp/boutik-pc.dump
```

## 10. Sauvegardes hors du serveur (S3)

Le serveur sauvegarde déjà la base chaque jour, mais **sur le même disque** : si la machine disparaît, les sauvegardes disparaissent avec elle. Copiez-les dans S3 :

1. **S3** → créez un bucket **privé** (laissez « Block all public access » activé). Dans ses réglages, ajoutez une *règle de cycle de vie* qui supprime les objets après 90 jours.
2. **IAM** → *Policies* → *Create policy* → onglet JSON → collez `deploy/aws-s3-policy.json` en remplaçant `NOM-DU-BUCKET` (deux fois) par le nom du bucket.
3. **IAM** → *Roles* → créez un rôle pour le service **EC2**, attachez cette politique.
4. **EC2** → votre instance → *Actions* → *Security* → *Modify IAM role* → choisissez ce rôle. (Aucune clé n'est stockée sur le serveur.)
5. Sur le serveur, ajoutez à `deploy/.env` : `BACKUP_S3_BUCKET=nom-du-bucket` et `AWS_REGION=la-région` (ex. `af-south-1`), puis :

```bash
cd ~/boutik-vinker/deploy && docker compose --profile s3 up -d
docker compose logs --tail 20 backup-sync     # doit afficher « sauvegardes envoyees vers S3 »
```

Contrôlez ensuite dans S3 que le dossier `backups/` contient un fichier `.dump`. **Faites une restauration d'essai** au moins une fois (voir le README du projet, section Sauvegardes).

## 11. Mettre à jour

Après chaque amélioration : commitez, puis relancez la même commande qu'à l'étape 7. Vos données et vos secrets ne sont pas touchés.

## 12. Si quelque chose ne marche pas

Sur le serveur, dans `~/boutik-vinker/deploy` :

```bash
docker compose ps                         # tout doit être « running » (db et server « healthy »)
docker compose logs --tail 50 server      # erreurs du serveur de synchronisation
docker compose logs --tail 50 web         # HTTPS et certificat
docker compose logs --tail 50 db
free -h                                   # mémoire disponible
```

- **Pas de HTTPS / erreur de certificat** : le domaine ne pointe pas encore vers l'IP (étape 5), ou les ports 80 et 443 ne sont pas ouverts dans le groupe de sécurité (étape 3).
- **La construction s'arrête (« Killed »)** : manque de mémoire. Vérifiez que le swap est actif (`swapon --show`) ou prenez une machine plus grande.
- **« deploy/.env est absent »** : refaites l'étape 6.

## 13. Sécurité

- Gardez `ADMIN_KEY` secrète et longue. Pour restreindre la console à votre adresse IP, remplacez dans `deploy/Caddyfile` la ligne `@api path …` par deux blocs : un pour `/enroll /sync /invite /devices` (public) et un pour `/admin /admin/*` avec `@mine remote_ip VOTRE_IP` (le reste reçoit une erreur 403).
- Limitez SSH à votre adresse (étape 3) et gardez le fichier `.pem` hors de git et du cloud public.
- La base n'est jamais exposée sur Internet.

## 14. Avant la fin de la période gratuite

Quand l'offre gratuite se termine, la machine peut être arrêtée et les données supprimées si vous ne passez pas en payant. Avant cette date : vérifiez que les sauvegardes S3 sont à jour, **téléchargez la dernière sur votre PC**, puis choisissez de rester sur AWS (en payant) ou de redéployer ailleurs avec les mêmes fichiers (ils fonctionnent sur n'importe quel serveur Ubuntu avec Docker).
