#!/usr/bin/env bash
set -euo pipefail
umask 077

fail() { printf 'NASSIJ VPS : %s\n' "$*" >&2; exit 1; }
usage() {
  printf '%s\n' 'sudo bash install-vps.sh check|install DOMAINE CERTIFICAT CLE_TLS [CONFIANCE PROFILS]'
  printf '%s\n' 'Recette locale : remplacer CONFIANCE PROFILS par --recette CLES_PUBLIQUES (domaine .test).'
}

if [[ ${1:-} == --help ]]; then usage; exit 0; fi
[[ $# == 6 && ( $1 == check || $1 == install ) ]] || { usage; exit 2; }
action=$1 domain=$2 cert=$3 cert_key=$4 trust=$5 profiles=$6
[[ $EUID == 0 && $(uname -s) == Linux ]] || fail 'Exécutez cette commande avec sudo sur un VPS Linux.'
[[ $domain =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$ && ${#domain} -le 253 ]] ||
  fail 'Saisissez le nom de domaine seul, en minuscules.'
for command in node npm openssl nginx systemctl systemd-analyze runuser useradd curl flock; do
  command -v "$command" >/dev/null || fail "Programme requis : $command."
done
[[ -d /run/systemd/system ]] || fail 'systemd doit être le gestionnaire de services du VPS.'
node_bin=$(readlink -f "$(command -v node)")
[[ $node_bin =~ ^/[/a-zA-Z0-9_.-]+$ ]] || fail 'Chemin Node.js incompatible avec systemd.'
"$node_bin" -e 'const [major, minor] = process.versions.node.split(".").map(Number);
  process.exit((major === 22 && minor >= 24) || major === 24 ? 0 : 1)' || fail 'Node.js 22.24 ou 24 requis.'
[[ $(stat -c '%u' "$node_bin") == 0 ]] || fail 'Installez Node.js pour le système, sous un chemin appartenant à root.'
socket=/run/mysqld/mysqld.sock
db_cli=$(command -v mariadb || command -v mysql) || fail 'Installez le client MariaDB.'
[[ -S $socket ]] && "$db_cli" --no-defaults --protocol=socket --socket="$socket" -u root -Nse 'SELECT VERSION()' |
  grep -q MariaDB || fail 'Démarrez MariaDB localement avec accès administratif par socket.'
[[ -d /etc/nginx/sites-available && -d /etc/nginx/sites-enabled ]] ||
  fail 'Configuration nginx Debian/Ubuntu avec sites-available et sites-enabled requise.'
for file in "$cert" "$cert_key" "$profiles"; do
  [[ $file =~ ^/[/a-zA-Z0-9_.-]+$ && -f $file ]] || fail "Chemin absolu de fichier requis : $file."
done
openssl x509 -in "$cert" -noout -checkend 0 >/dev/null &&
  openssl verify -partial_chain -trusted "$cert" -verify_hostname "$domain" "$cert" >/dev/null ||
  fail 'Le certificat doit être en cours de validité et couvrir le domaine choisi.'
[[ $(openssl x509 -in "$cert" -noout -pubkey) == "$(openssl pkey -in "$cert_key" -passin pass: -pubout)" ]] ||
  fail 'Le certificat et la clé TLS doivent correspondre.'
mode=production
bind=
if [[ $trust == --recette ]]; then
  [[ $domain == *.test ]] || fail 'La recette utilise un domaine .test et une écoute locale.'
  mode=recette
  bind=127.0.0.1:
else
  [[ $trust =~ ^/[/a-zA-Z0-9_.-]+$ && -f $trust ]] || fail 'Documents signés de l’éditeur requis.'
fi

source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
[[ -f $source_dir/VERSION.txt && -f $source_dir/app.cjs && -f $source_dir/package-lock.json ]] ||
  fail 'Extrayez le paquet NASSIJ-VPS vérifié avant de lancer son installateur.'
target=/srv/nassij
unit=/etc/systemd/system/nassij.service
site=/etc/nginx/sites-available/nassij
enabled=/etc/nginx/sites-enabled/nassij
[[ -d /srv ]] || fail 'Le répertoire /srv doit être disponible.'

exec 9>/run/lock/nassij-vps.lock
flock -n 9 || fail 'Une préparation NASSIJ est déjà en cours.'
identity=$(printf '%s\n' "$domain" "$cert" "$cert_key" "$mode" "$node_bin" "$(cat "$source_dir/VERSION.txt")")
if [[ -e $target || -L $target ]]; then
  [[ -d $target && ! -L $target && -f $target/vps-installation && ! -L $target/vps-installation &&
    $(stat -c '%u:%a' "$target") == 0:755 && $(cat "$target/vps-installation") == "$identity" ]] ||
    fail 'Une installation existe dans /srv/nassij. Suivez la procédure de reprise ou de mise à jour de cette installation.'
else
  for file in "$unit" "$site" "$enabled"; do
    [[ ! -e $file && ! -L $file ]] || fail "Configuration existante à conserver : $file."
  done
  ! getent passwd nassij >/dev/null || fail 'Un compte nassij existe déjà. Identifiez son installation avant de continuer.'
  "$node_bin" --input-type=module -e '
    import { createServer } from "node:net";
    createServer().once("error", () => { process.exitCode = 1; })
      .listen(3000, "127.0.0.1", function () { this.close(); });' ||
    fail 'Le port interne 3000 est déjà utilisé. Conservez le service qui l’occupe.'
fi
if [[ $action == check ]]; then
  printf '%s\n' 'Prérequis système vérifiés. L’installation contrôle aussi les publications et les accès à la base.'
  exit 0
fi

if [[ ! -d $target ]]; then
  stage=$(mktemp -d /srv/.nassij-vps.XXXXXXXX)
  printf '%s\n' "$identity" > "$stage/vps-installation"
  chmod 0755 "$stage"
  mv -T "$stage" "$target"
fi
if ! getent passwd nassij >/dev/null; then
  useradd --system --user-group --home-dir "$target/config" --shell /usr/sbin/nologin nassij
fi
[[ $(getent passwd nassij | cut -d: -f6) == "$target/config" &&
  $(id -u nassij) != 0 && $(id -gn nassij) == nassij ]] || fail 'Le compte de service nassij est incompatible.'
install -d -m 0700 -o nassij -g nassij "$target/config"
install -d -m 0755 "$target/publications"

if [[ ! -d $target/app ]]; then
  install -d -m 0755 "$target/app-preparation"
  cp -a -- "$source_dir"/{app.cjs,apps,packages,package.json,package-lock.json} "$target/app-preparation/"
  (cd -- "$target/app-preparation"; npm ci --omit=dev --ignore-scripts --no-audit --no-fund) ||
    fail 'Échec de la récupération des dépendances. Relancez la même commande après avoir corrigé l’accès au registre npm.'
  chown -hR root:nassij "$target/app-preparation"
  chmod -R g+rX,o-rwx "$target/app-preparation"
  mv -T "$target/app-preparation" "$target/app"
fi
prepare=$target/app/apps/nassij/src/vps-preparation.js
runuser -u nassij -- "$node_bin" -v >/dev/null ||
  fail 'Le compte nassij doit avoir accès à Node.js.'

publish() {
  local from=$1 dest=$2 mode=$3 scratch
  if [[ -e $dest || -L $dest ]]; then
    [[ -f $dest && ! -L $dest ]] && cmp -s "$from" "$dest" || fail "Fichier existant à conserver : $dest."
    return
  fi
  scratch=$(mktemp "${dest}.XXXXXXXX")
  install -m "$mode" "$from" "$scratch"
  if ! ln -- "$scratch" "$dest"; then
    rm -f -- "$scratch"
    fail "Modification concurrente : $dest."
  fi
  rm -f -- "$scratch"
}
work=$(mktemp -d "$target/.preparation.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
{
  printf 'NASSIJ_INSTALL_HOME=%s/config\nNASSIJ_SYSTEMD_GUIDED=1\n' "$target"
  printf 'NASSIJ_PUBLIC_ORIGIN=https://%s\nNASSIJ_MODE=%s\n' "$domain" "$mode"
  printf 'NASSIJ_HOST=127.0.0.1\nNASSIJ_PORT=3000\nNASSIJ_TRUSTED_PROXY_IPS=127.0.0.1\n'
  if [[ $mode == production ]]; then
    publish "$trust" "$target/publications/confiance.jwt" 0644
    publish "$profiles" "$target/publications/profils.jwt" 0644
    runuser -u nassij -- "$node_bin" "$prepare" publications "$target/publications/confiance.jwt" "$target/publications/profils.jwt" ||
      fail 'Le paquet et les documents éditeur doivent disposer de la même ancre de confiance officielle.'
    printf 'NASSIJ_TRUST_FILE=%s/publications/confiance.jwt\nNASSIJ_REGULATORY_FILE=%s/publications/profils.jwt\n' "$target" "$target"
  else
    keys=$("$node_bin" --input-type=module -e '
      import { readFileSync } from "node:fs";
      import { createPublicKey } from "node:crypto";
      const keys = Object.entries(JSON.parse(readFileSync(process.argv[1], "utf8")));
      if (!keys.length || !keys.every(([id,pem]) => /^recette-[A-Za-z0-9_-]{1,45}$/.test(id) &&
        typeof pem === "string" && /^-----BEGIN PUBLIC KEY-----[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\s*$/.test(pem) &&
        createPublicKey(pem).asymmetricKeyType === "ed25519")) process.exit(1);
      console.log(JSON.stringify(Object.fromEntries(keys)));' "$profiles") || fail 'Clés publiques de recette invalides.'
    printf "NASSIJ_LICENCE_PUBLIC_KEYS='%s'\n" "$keys"
    printf 'NASSIJ_LICENCE_SERVER=http://127.0.0.1:3001\n'
  fi
} > "$work/environment"
publish "$work/environment" "$target/vps.env" 0600

plan=$target/mariadb-preparation.json
credentials=$target/config/mariadb-vps.json
if [[ ! -e $target/config/installation.json && ! -e $target/config/installation-en-cours.json ]]; then
  if [[ -e $plan || ! -e $credentials ]]; then
    "$node_bin" "$prepare" database "$target" "$socket" 3306 ||
      fail 'Vérifiez MariaDB et relancez la même commande de préparation.'
    publish "$plan" "$credentials" 0600
    chown -h nassij:nassij "$credentials"
    rm -- "$plan"
  fi
fi

cat > "$work/service" <<EOF
[Unit]
Description=NASSIJ
After=network.target mariadb.service

[Service]
User=nassij
Group=nassij
WorkingDirectory=$target/app
EnvironmentFile=$target/vps.env
ExecStart=$node_bin $target/app/app.cjs
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$target/config
UMask=0077

[Install]
WantedBy=multi-user.target
EOF
mkdir "$work/verification"
cp "$work/service" "$work/verification/nassij.service"
systemd-analyze verify "$work/verification/nassij.service" || fail 'Unité systemd invalide.'
publish "$work/service" "$unit" 0644

cat > "$work/site" <<EOF
server {
  listen ${bind}443 ssl;
  server_name $domain;
  ssl_certificate $cert;
  ssl_certificate_key $cert_key;
  client_max_body_size 12m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$remote_addr;
    proxy_set_header X-Forwarded-Proto https;
  }
}
server {
  listen ${bind}80;
  server_name $domain;
  return 301 https://\$host\$request_uri;
}
EOF
publish "$work/site" "$site" 0644
linked=0
if [[ ! -e $enabled && ! -L $enabled ]]; then
  ln -s -- "$site" "$enabled"
  linked=1
fi
[[ -L $enabled && $(readlink "$enabled") == "$site" ]] ||
  fail "Lien nginx existant à conserver : $enabled."
if ! nginx -t > "$work/nginx-check" 2>&1 || grep -F 'conflicting server name' "$work/nginx-check" | grep -F "\"$domain\"" >/dev/null; then
  if [[ $linked == 1 ]]; then rm -- "$enabled"; fi
  cat "$work/nginx-check" >&2
  fail 'Vérifiez la configuration nginx avant de relancer.'
fi

systemctl daemon-reload
systemctl enable --now nassij.service
if systemctl is-active --quiet nginx; then systemctl reload nginx; else systemctl start nginx; fi
ca_options=()
if [[ $mode == recette ]]; then ca_options=(--cacert "$cert"); fi
for attempt in {1..20}; do
  status=$(curl --noproxy '*' --silent --show-error "${ca_options[@]}" --max-time 2 --resolve "$domain:443:127.0.0.1" \
    --output "$work/health" --write-out '%{http_code}' "https://$domain/health" 2>/dev/null) || status=
  if [[ $status == 200 || $status == 503 ]] && grep -q '"application":"nassij"' "$work/health"; then
    printf 'Assistant FR : https://%s/install?lang=fr\nمعالج التثبيت : https://%s/install?lang=ar\n' "$domain" "$domain"
    if [[ ! -e $target/config/installation.json ]]; then
      printf 'Code privé à saisir dans l’assistant : '
      cat "$target/config/acces-installation.txt"
    fi
    exit 0
  fi
  sleep 1
done
fail 'Assistant indisponible. Consultez sudo journalctl -u nassij.service et relancez la même commande.'
