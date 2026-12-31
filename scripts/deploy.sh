#!/bin/bash
# Runs ON THE SERVER. GitHub Actions streams this file over SSH (see .github/workflows/deploy.yml),
# so there is nothing to upload by hand. Override APP_DIR / PM2_NAME / BRANCH via the environment if needed.
set -euo pipefail

APP_DIR="${APP_DIR:-/home/main/htdocs/nextgenbusiness.co.in}"
PM2_NAME="${PM2_NAME:-nextgenbusiness}"
BRANCH="${BRANCH:-main}"

# non-interactive SSH sessions don't load nvm, so load it for node/npm/pm2
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

cd "$APP_DIR"
echo "==> Pulling $BRANCH"
git fetch origin "$BRANCH"
git reset --hard "origin/$BRANCH"   # untracked files (.env, uploads) are left alone

echo "==> Installing dependencies"
npm ci

echo "==> Building"
npm run build

echo "==> Restarting $PM2_NAME"
pm2 restart "$PM2_NAME" --update-env
pm2 save

echo "==> Deployed $(git rev-parse --short HEAD)"
