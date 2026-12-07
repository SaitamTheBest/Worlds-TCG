#!/usr/bin/env bash
# Sauvegarde chiffrée de la base, des fichiers envoyés et des clés de protection.
# Usage (cron, utilisateur deploy) : bash /opt/worlds-tcg/current/backup.sh
set -Eeuo pipefail
umask 077
base=${BACKUP_BASE:-/opt/worlds-tcg}
out=${BACKUP_DIR:-$base/backups/chiffrees}
passfile=${BACKUP_PASSPHRASE_FILE:-$base/backup-passphrase}
keep_days=${BACKUP_KEEP_DAYS:-14}
[[ -s $passfile ]] || { echo "Phrase de passe absente : $passfile" >&2; exit 1; }
if [[ -n ${COMPOSE_CMD:-} ]]; then read -ra compose <<< "$COMPOSE_CMD"
else compose=(docker compose --project-name worlds-tcg --env-file "$base/current/runtime.env" -f "$base/current/docker-compose.prod.yml"); fi

mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
"${compose[@]}" exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$work/database.dump"
"${compose[@]}" exec -T web-tcg tar -C / -cf - app/wwwroot/uploads keys > "$work/files.tar"
archive="$out/worlds-tcg-$(date -u +%Y%m%dT%H%M%SZ).tar.gpg"
tar -C "$work" -cf - database.dump files.tar |
  gpg --batch --quiet --symmetric --cipher-algo AES256 --pinentry-mode loopback --passphrase-file "$passfile" -o "$archive.part"
mv "$archive.part" "$archive"
find "$out" -name 'worlds-tcg-*.tar.gpg' -mtime +"$keep_days" -delete
echo "$archive"
