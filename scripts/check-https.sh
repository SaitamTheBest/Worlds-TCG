#!/usr/bin/env bash
# Contrôle HTTPS d'un domaine public, en lecture seule, certificats toujours validés.
# Usage : bash scripts/check-https.sh worlds-tcg.com [jours_minimum_avant_expiration]
set -uo pipefail
domain=${1:?Usage : check-https.sh DOMAINE [JOURS]}
days=${2:-14}
[[ $domain =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Domaine invalide" >&2; exit 2; }
failures=0
ok() { echo "OK    $*"; }
ko() { echo "ECHEC $*"; failures=$((failures + 1)); }
note() { echo "INFO  $*"; }
get() { curl -sS -m 20 -o /dev/null "$@" 2>/dev/null; }

ip=$(get -w '%{remote_ip}' "https://$domain/health")
[[ -n $ip ]] && ok "résolution DNS et connexion : $ip" || ko "impossible de joindre https://$domain (DNS, TCP 443 ou TLS)"

read -r code location <<< "$(get -w '%{http_code} %{redirect_url}' "http://$domain/")"
[[ $code =~ ^30[18]$ && $location == "https://$domain/"* ]] && ok "HTTP redirige vers HTTPS ($code)" || ko "HTTP répond $code vers '$location'"

code=$(get -4 -w '%{http_code}' "https://$domain/health")
[[ $code == 200 ]] && ok "IPv4 : /health 200" || ko "IPv4 : /health $code"
if nslookup -type=AAAA "$domain" 2>/dev/null | grep -qiE "has AAAA|AAAA address"; then
  code=$(get -6 -w '%{http_code}' "https://$domain/health")
  [[ $code == 200 ]] && ok "IPv6 : /health 200" || ko "IPv6 annoncée mais /health $code"
else note "pas d'enregistrement AAAA : IPv6 non proposée"; fi

tls=$(echo | openssl s_client -connect "$domain:443" -servername "$domain" -verify_hostname "$domain" -verify_return_error 2>/dev/null)
grep -q "Verify return code: 0" <<< "$tls" && ok "chaîne et nom du certificat valides" || ko "certificat refusé (chaîne, nom ou date)"
cert=$(openssl x509 2>/dev/null <<< "$tls")
if [[ -n $cert ]]; then
  note "$(openssl x509 -noout -issuer -enddate <<< "$cert" | tr '\n' ' ')"
  openssl x509 -noout -checkend $((days * 86400)) <<< "$cert" >/dev/null && ok "expire dans plus de $days jours" || ko "expire dans moins de $days jours"
fi

for v in tls1_2 tls1_3; do
  echo | openssl s_client -connect "$domain:443" -servername "$domain" -$v >/dev/null 2>&1 && ok "$v accepté" || ko "$v refusé"
done
for v in tls1 tls1_1; do
  echo | openssl s_client -connect "$domain:443" -servername "$domain" -$v -cipher 'DEFAULT@SECLEVEL=0' >/dev/null 2>&1 && ko "$v accepté (obsolète)" || ok "$v refusé"
done

headers=$(curl -sS -m 20 -D - -o /dev/null "https://$domain/Auth" 2>/dev/null)
for h in strict-transport-security content-security-policy x-content-type-options; do
  grep -qi "^$h:" <<< "$headers" && ok "en-tête $h" || ko "en-tête $h absent"
done
grep -qiE '^alt-svc:.*h3' <<< "$headers" && note "HTTP/3 annoncé : vérifier que UDP 443 est réellement ouvert"

for path in / /Auth /Auth/ForgotPassword /Home/Privacy /Inventory /hubs/notifications; do
  read -r code location <<< "$(get -w '%{http_code} %{redirect_url}' "https://$domain$path")"
  if [[ $code == 000 || $code == 5* ]]; then ko "$path : $code"
  elif [[ -n $location && $location != "https://$domain/"* ]]; then ko "$path redirige hors HTTPS : ${location%%\?*}"
  else ok "$path : $code"; fi
done

insecure=$(curl -sS -m 20 "https://$domain/Auth" 2>/dev/null | grep -coE "(src|action)=[\"'](http|ws):|<link[^>]+href=[\"']http:")
[[ $insecure == 0 ]] && ok "aucune ressource HTTP/WS sur /Auth" || ko "$insecure ressource(s) non sécurisée(s) sur /Auth"

echo "--- $failures échec(s)"
[[ $failures == 0 ]]
