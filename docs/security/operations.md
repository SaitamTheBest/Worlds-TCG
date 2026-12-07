# Exploitation

## Sauvegarde chiffrée (à planifier sur le VPS)
```sh
# une seule fois, avec l'utilisateur deploy (gpg requis)
(umask 077; openssl rand -base64 32 > /opt/worlds-tcg/backup-passphrase)
```
Conservez une copie de cette phrase de passe **hors du VPS** : sans elle, les archives sont illisibles.
```cron
MAILTO=vous@example.org
15 3 * * * bash /opt/worlds-tcg/current/backup.sh >/dev/null
```
`MAILTO` n'envoie les erreurs que si un agent de courrier est installé sur le VPS. Les archives
(`/opt/worlds-tcg/backups/chiffrees`, 14 jours) doivent être **copiées hors du serveur**.
Les dumps SQL d'avant déploiement (10 conservés) ne sont pas chiffrés (mode 600).

## Restauration
Contrôle mensuel, sans toucher à la production :
```sh
bash restore-check.sh sauvegarde.tar.gpg /chemin/phrase-de-passe
```
Restauration réelle : arrêtez `web-tcg`, déchiffrez avec `gpg --decrypt … | tar -xf -`, restaurez
`database.dump` avec `pg_restore --clean --if-exists` dans le conteneur `postgres`, remettez
`files.tar` dans les volumes `uploads` et `keys`, puis relancez et vérifiez `/health`.
Répétez d'abord la manœuvre sur une machine de test.

## Supervision
Voir la section supervision de [deploy/README.md](../../deploy/README.md). Alertes : disponibilité,
PostgreSQL, certificat, erreurs 5xx, lenteur, ressources, disque, rafale de refus (403/413/429).
Il n'existe **pas** d'alerte sur l'échec d'une sauvegarde.

Journal de sécurité : `docker compose … logs web-tcg | grep Security`.
Mouvements de monnaie d'un joueur :
```sql
SELECT * FROM "BalanceAudit" WHERE "UserId" = '…' ORDER BY "At" DESC;
```
`BalanceAudit` grossit sans purge : fixez une durée de conservation.

## En cas de compromission
1. **Contenir** : couper l'accès public (`stop caddy`), désactiver le workflow GitHub.
2. **Conserver les preuves** : journaux, copie de la base et des disques avant toute modification.
3. **Révoquer** : mots de passe PostgreSQL, clé SSH de déploiement, clé SMTP, webhooks, jetons GitHub.
4. **Fermer les sessions** : renouveler le volume `protection_keys` et les `SecurityStamp`.
5. **Corriger puis reconstruire** depuis un dépôt sain, restaurer si les données sont altérées.
6. **Économie** : retrouver les mouvements anormaux dans `BalanceAudit`.
7. **Informer** : données personnelles touchées → notification CNIL sous 72 h et information des joueurs.
