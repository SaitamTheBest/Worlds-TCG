# Déploiement sécurisé

L'installation de base (VPS, DNS, SMTP, secrets GitHub) reste décrite dans [deploy/README.md](../../deploy/README.md).
**Tout push sur `master` déploie en production.**

## Avant la première livraison de ce durcissement
1. **Changez le mot de passe PostgreSQL** (production et développement). Dans la base : `ALTER ROLE <utilisateur> PASSWORD '…';`, puis mettez à jour le secret
   `POSTGRES_PASSWORD` et votre `.env` local. Réutilisé ailleurs ? Changez-le aussi là-bas.
2. Faites une sauvegarde vérifiée ([exploitation](operations.md)).
3. Effets à prévoir : tous les joueurs sont déconnectés une fois (cookies renommés), le conteneur
   PostgreSQL est recréé une fois (volume conservé), les parties en cours sont interrompues.

La migration `SecurityHardening` s'applique au démarrage. Après vérification des données, validez les
contraintes créées en `NOT VALID` :
```sql
SELECT "Id" FROM "AspNetUsers" WHERE "Balance" < 0 OR "CardBalance" < 0;
SELECT "Id" FROM "UserCardCollections" WHERE "Quantity" < 0;
ALTER TABLE "AspNetUsers" VALIDATE CONSTRAINT "CK_User_NonNegativeBalances";
ALTER TABLE "UserCardCollections" VALIDATE CONSTRAINT "CK_Collection_NonNegativeQuantity";
```

## Compte de base sans superdroits
À faire une fois, après la livraison, sur le VPS :
```sh
cd /opt/worlds-tcg/current
read -rs APP_PASSWORD
docker compose -p worlds-tcg --env-file runtime.env -f docker-compose.prod.yml exec -T postgres \
  sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v app_user=worlds_app -v app_password="$0" -f -' \
  "$APP_PASSWORD" < db-app-role.sql
```
Ajoutez les secrets d'environnement `APP_DB_USER` et `APP_DB_PASSWORD`, puis redéployez. Retour arrière :
supprimez ces deux secrets et redéployez (le superutilisateur garde l'accès aux objets).

## HSTS
Commencez à un jour (défaut). Après une semaine sans incident, passez `HSTS_MAX_AGE` à `604800`, puis
`31536000`, dans l'environnement Compose du VPS (`runtime.env` est régénéré à chaque livraison : pour une
valeur durable, changez le défaut dans `deploy/Caddyfile`). Un navigateur retient la valeur : elle ne se
reprend pas. N'ajoutez `includeSubDomains` ou `preload` qu'après inventaire de tous les sous-domaines.

## Certificats
Renouvellement automatique par Caddy ; ports 80 et 443 ouverts et DNS correct requis. Ne supprimez pas le
volume `caddy_data`. Alerte `CertificateExpiring` à moins de 14 jours si la supervision est active.

## HTTPS et WSS en local
```sh
docker compose -f docker-compose.yml -f docker-compose.tls.yml up -d --build
```
Site sur `https://localhost:8443`. Pour faire confiance à l'autorité locale, copiez puis importez
`/data/caddy/pki/authorities/local/root.crt` du conteneur `caddy` dans le magasin « Autorités racines de
confiance ». Retirez-la quand vous n'en avez plus besoin.

## Secrets
Source de production : secrets de l'environnement GitHub `production` ; sur le VPS, `runtime.env` en mode 600.
Ni dépôt, ni image, ni journaux (`config` toujours avec `--quiet`). Après une fuite, **révoquez d'abord**,
réécrire l'historique ne suffit pas.

## Paramètres propres à votre installation
`APP_DOMAIN`, `ACME_EMAIL`, accès `VPS_*`, `POSTGRES_*`, `APP_DB_*`, `SMTP_*`, domaine et secrets de supervision.

## Cloudflare (non activé, préparation)
Si vous placez Cloudflare devant : mode **Full (strict)**, jamais « Flexible » ; restreignez les ports
80/443 aux plages Cloudflare ; déclarez ces plages dans `trusted_proxies` de Caddy, sinon toutes les
limites par IP verront la même adresse ; WebSockets activés ; aucune mise en cache des pages
authentifiées ; ne laissez pas Rocket Loader modifier les scripts (CSP).

## Pare-feu et SSH (à faire sur le VPS, non vérifié)
Entrées autorisées : SSH, 80, 443. Authentification par clé seulement, pas de connexion root. Vérifiez
depuis une console OVH avant de fermer votre session. L'utilisateur `deploy` est dans le groupe `docker` :
il équivaut à root.

## Retour arrière
Le script de déploiement rétablit l'image précédente si le contrôle HTTPS échoue. La migration est
additive : l'ancienne image fonctionne avec le nouveau schéma. Pour revenir manuellement, relancez le
workflow sur un commit antérieur. Restaurer la base efface les actions postérieures : dernier recours.
