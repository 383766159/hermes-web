#!/usr/bin/env bash
set -euo pipefail

# Build Hermes Web locally and deploy static output over SSH.
# Usage:
#   bash scripts/deploy.sh <ssh-host> [remote-dir]
# Or configure DEPLOY_HOST / DEPLOY_DIR / DEPLOY_PUBLIC_URL in .env.local

if [[ -f .env.local ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env.local
  set +a
fi

SSH_HOST="${1:-${DEPLOY_HOST:-}}"
REMOTE_DIR="${2:-${DEPLOY_DIR:-/var/www/new}}"
PUBLIC_URL="${DEPLOY_PUBLIC_URL:-}"

if [[ -z "${SSH_HOST}" ]]; then
  echo "Error: missing deploy target SSH host."
  echo "Usage: bash scripts/deploy.sh <ssh-host> [remote-dir]"
  echo "   or: set DEPLOY_HOST in .env.local (see .env.example)"
  exit 1
fi

echo "==> 1/3 Typechecking..."
pnpm typecheck

echo "==> 2/3 Building production bundle (base=${VITE_BASE_PATH:-/new/})..."
pnpm build

echo "==> 3/3 Uploading dist/ to ${SSH_HOST}:${REMOTE_DIR} ..."
# Stream tar archive over SSH (works without rsync on the remote host) and replace atomically
STAGE="/tmp/hermes-web-dist"
COPYFILE_DISABLE=1 tar -czf - -C dist . | ssh "${SSH_HOST}" "rm -rf ${STAGE} && mkdir -p ${STAGE} && tar -xzf - -C ${STAGE} && sudo find ${REMOTE_DIR} -mindepth 1 -delete && sudo cp -a ${STAGE}/. ${REMOTE_DIR}/ && sudo chown -R www-data:www-data ${REMOTE_DIR} && rm -rf ${STAGE}"

if [[ -n "${PUBLIC_URL}" ]]; then
  echo "Done! Live at ${PUBLIC_URL}"
else
  echo "Done! Deployed to ${SSH_HOST}:${REMOTE_DIR}"
fi
