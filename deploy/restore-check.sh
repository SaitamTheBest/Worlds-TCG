#!/usr/bin/env bash
# Prouve qu'une sauvegarde se restaure, dans un PostgreSQL jetable sans réseau. Ne touche pas à la production.
# Usage : bash restore-check.sh sauvegarde.tar.gpg fichier-phrase-de-passe
set -Eeuo pipefail
umask 077
archive=${1:?Sauvegarde requise}
passfile=${2:?Fichier de phrase de passe requis}
work=$(mktemp -d)
name="worlds-restore-check-$$"
trap 'docker rm -f -v "$name" >/dev/null 2>&1 || true; rm -rf -- "$work"' EXIT
gpg --batch --quiet --decrypt --pinentry-mode loopback --passphrase-file "$passfile" "$archive" | tar -C "$work" -xf -
tar -tf "$work/files.tar" >/dev/null
docker run -d --name "$name" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 >/dev/null
for _ in $(seq 60); do docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$name" createdb -U postgres restored
docker exec -i "$name" pg_restore -U postgres -d restored --no-owner --exit-on-error < "$work/database.dump"
docker exec "$name" psql -U postgres -d restored -tA -c \
  'select format($$comptes=%s migrations=%s$$, (select count(*) from "AspNetUsers"), (select count(*) from "__EFMigrationsHistory"))'
echo "Restauration vérifiée : $archive"
