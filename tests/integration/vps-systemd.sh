#!/usr/bin/env bash
# Runs only on an isolated Ubuntu Actions runner with the fixture MariaDB on its local socket.
set -euo pipefail
umask 077

archive=$(realpath "$1")
fixture=$(mktemp -d)
cert=$fixture/cert.pem
key=$fixture/key.pem
public=$fixture/public.json
domain=nassij-install.test
origin=https://$domain
trap 'rm -rf -- "$fixture"' EXIT

openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 -subj "/CN=$domain" \
  -addext "subjectAltName=DNS:$domain" -out "$cert" -keyout "$key" >/dev/null 2>&1
node --input-type=module -e '
  import { generateKeyPairSync } from "node:crypto";
  const { publicKey } = generateKeyPairSync("ed25519");
  console.log(JSON.stringify({ "recette-vps": publicKey.export({ type:"spki", format:"pem" }) }));
' > "$public"
(cd "$(dirname "$archive")" && grep -F "  $(basename "$archive")" SHA256SUMS.txt | sha256sum --strict -c -)
tar -xzf "$archive" -C "$fixture"
test ! -e /srv/nassij
sudo install -d /opt/nassij-ci/bin
sudo install -m 0755 "$(readlink -f "$(command -v node)")" /opt/nassij-ci/bin/node
invoke() { sudo env PATH="/opt/nassij-ci/bin:$PATH" bash "$fixture/install-vps.sh" "$@"; }
db() { sudo mysql --no-defaults --protocol=socket -u root -N "$@"; }
request() { curl -fsS --noproxy '*' --cacert "$cert" --resolve "$domain:443:127.0.0.1" "$@"; }

invoke check "$domain" "$cert" "$key" --recette "$public"
test ! -e /srv/nassij

# An existing installation belongs to its operator. Neither preflight nor install may adopt it.
sudo mkdir /srv/nassij
sudo touch /srv/nassij/existant
if invoke install "$domain" "$cert" "$key" --recette "$public"; then exit 1; fi
sudo test -f /srv/nassij/existant
sudo rm /srv/nassij/existant
sudo rmdir /srv/nassij

db -e 'CREATE DATABASE ancien; CREATE TABLE ancien.sentinelle (texte VARCHAR(30)); INSERT INTO ancien.sentinelle VALUES ("conserver");'
invoke install "$domain" "$cert" "$key" --recette "$public" > "$fixture/result"
test "$(curl -fsS --noproxy '*' --resolve "$domain:80:127.0.0.1" -o /dev/null -w '%{redirect_url}' "http://$domain/install")" = "$origin/install"
pid=$(systemctl show -p MainPID --value nassij.service)
test "$pid" -gt 0
test "$(ps -p "$pid" -o user= | xargs)" = nassij
test "$(sudo stat -c '%a:%U:%G' /srv/nassij/app)" = 750:root:nassij
test "$(sudo stat -c '%a:%U:%G' /srv/nassij/app/app.cjs)" = 640:root:nassij
test "$(sudo stat -c '%a:%U' /srv/nassij/config/mariadb-vps.json)" = 600:nassij
database=$(sudo jq -r .database /srv/nassij/config/mariadb-vps.json)
sudo mysql --no-defaults --protocol=socket -u root -N -e "SHOW GRANTS FOR '$database'@'127.0.0.1'" > "$fixture/grants"
grep -F "ON \`$database\`.*" "$fixture/grants"
if grep -F 'ALL PRIVILEGES ON *.*' "$fixture/grants"; then exit 1; fi
db_digest=$(sudo sha256sum /srv/nassij/config/mariadb-vps.json)
invoke install "$domain" "$cert" "$key" --recette "$public" > "$fixture/repeated"
test "$db_digest" = "$(sudo sha256sum /srv/nassij/config/mariadb-vps.json)"
test "$pid" = "$(systemctl show -p MainPID --value nassij.service)"
sudo systemctl stop nassij.service
invoke install "$domain" "$cert" "$key" --recette "$public" > "$fixture/resumed"
test "$db_digest" = "$(sudo sha256sum /srv/nassij/config/mariadb-vps.json)"
pid=$(systemctl show -p MainPID --value nassij.service)
test "$pid" -gt 0

request "$origin/install?lang=ar" > "$fixture/form"
grep -q 'dir="rtl"' "$fixture/form"
grep -q 'name="smtpHost"' "$fixture/form"
if grep -q 'name="password"' "$fixture/form"; then exit 1; fi
code=$(sudo cat /srv/nassij/config/acces-installation.txt)
test "$(request -o /dev/null -w '%{http_code}' -H "Origin: $origin" --data-urlencode 'code=invalide' "$origin/install" || true)" = 403
request -H "Origin: $origin" --data-urlencode "code=$code" "$origin/install" > "$fixture/prepared"
grep -q 'Base préparée' "$fixture/prepared"
for attempt in {1..30}; do
  if request "$origin/health" > "$fixture/health" 2>/dev/null; then break; fi
  sleep 1
done
grep -q '"status":"ready"' "$fixture/health"
test "$pid" != "$(systemctl show -p MainPID --value nassij.service)"
sudo test ! -e /srv/nassij/config/mariadb-vps.json
test "$(sudo stat -c '%a:%U' /srv/nassij/config/installation.json)" = 600:nassij
request "$origin/install?lang=fr" > "$fixture/wizard"
grep -q 'Clé de licence' "$fixture/wizard"
test "$(db -e 'SELECT texte FROM ancien.sentinelle')" = conserver
test "$(db -e "SELECT realm FROM \`$database\`.app_realm")" = nassij
configuration=$(sudo sha256sum /srv/nassij/config/installation.json)
invoke install "$domain" "$cert" "$key" --recette "$public" > "$fixture/installed"
if grep -q 'Code privé' "$fixture/installed"; then exit 1; fi
test "$configuration" = "$(sudo sha256sum /srv/nassij/config/installation.json)"
printf '%s\n' 'Installation extraite, HTTPS, systemd, isolation et reprise vérifiés.'
