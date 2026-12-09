#!/usr/bin/env bash
# Puts the latest code live. Run on the server as the congress user:
#
#   cd /srv/congress-app && bash deploy/release.sh
set -euo pipefail
cd /srv/congress-app
git pull --ff-only
pnpm install --frozen-lockfile
pnpm prisma migrate deploy
# The client is generated code, not in git, so it has to follow every schema change.
pnpm prisma generate
pnpm build
sudo systemctl restart congress-web
