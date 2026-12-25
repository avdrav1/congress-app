#!/usr/bin/env bash
# Prepares a fresh Ubuntu 24.04 server to run the app. Run once, as root:
#
#   DOMAIN=example.org bash setup.sh
#
# It installs Node, pnpm, Docker and Caddy, clones the app to /srv/congress-app
# under its own user, starts Postgres, and installs the services and timers.
# It does not load any data: see "Deploying" in the README for the next steps.
set -euo pipefail

: "${DOMAIN:?Set DOMAIN to the domain name of the site, e.g. DOMAIN=example.org}"
REPO="${REPO:-https://github.com/avdrav1/congress-app.git}"
APP=/srv/congress-app

export DEBIAN_FRONTEND=noninteractive
apt-get update
# poppler-utils has pdftotext, which the House stock trades load reads the filings with.
apt-get install -y ca-certificates curl git ufw caddy docker.io docker-compose-v2 poppler-utils
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
npm install -g pnpm@11

# Only SSH and the web are reachable; Postgres listens on localhost alone.
ufw allow OpenSSH
ufw allow 80,443/tcp
ufw --force enable

id congress >/dev/null 2>&1 || useradd --system --create-home --shell /bin/bash congress
usermod -aG docker congress
# The release script restarts the site; that is the one thing the app user may do as root.
echo "congress ALL=(root) NOPASSWD: /usr/bin/systemctl restart congress-web" > /etc/sudoers.d/congress
chmod 440 /etc/sudoers.d/congress
mkdir -p "$APP"
chown congress:congress "$APP"
[ -d "$APP/.git" ] || sudo -u congress git clone "$REPO" "$APP"

if [ ! -f "$APP/.env" ]; then
  PASSWORD="$(openssl rand -hex 24)"
  sudo -u congress cp "$APP/.env.example" "$APP/.env"
  sed -i \
    -e "s|^DATABASE_URL=.*|DATABASE_URL=\"postgresql://congress:${PASSWORD}@localhost:5433/congress\"|" \
    -e "s|^APP_URL=.*|APP_URL=\"https://${DOMAIN}\"|" \
    -e "s|^CALL_HASH_SECRET=.*|CALL_HASH_SECRET=\"$(openssl rand -hex 24)\"|" \
    "$APP/.env"
  echo "POSTGRES_PASSWORD=\"${PASSWORD}\"" >> "$APP/.env"
  chmod 600 "$APP/.env"
fi

cd "$APP"
sudo -u congress mkdir -p data/raw data/backups
sudo -u congress docker compose up -d
sudo -u congress pnpm install --frozen-lockfile

sed "s/DOMAIN/${DOMAIN}/g" deploy/Caddyfile > /etc/caddy/Caddyfile
cp deploy/*.service deploy/*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now congress-ingest.timer congress-digest.timer congress-backup.timer congress-states.timer congress-alert.timer
systemctl reload caddy

echo "Server prepared. Next: restore the database, then run deploy/release.sh (see the README)."
