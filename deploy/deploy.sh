#!/usr/bin/env bash
# Updates, builds and restarts Orbit Arena on the VPS.
#
#   bash /opt/orbit-arena/deploy/deploy.sh             # pull origin/main and deploy
#   bash /opt/orbit-arena/deploy/deploy.sh --no-pull   # deploy the current checkout
#
# Runs as the `deploy` user (GitHub Actions calls it over SSH).
set -euo pipefail

# Everything lives in a function: bash parses it whole before running, so the
# `git reset` below can safely replace this very file mid-deploy.
main() {
  local app_dir="${APP_DIR:-/opt/orbit-arena}"
  local env_file="${ORBIT_ENV_FILE:-/etc/orbit-arena/orbit-arena.env}"
  local branch="${DEPLOY_BRANCH:-main}"

  cd "$app_dir"

  if [[ "${1:-}" != "--no-pull" ]]; then
    git fetch --prune origin "$branch"
    git reset --hard "origin/$branch"
  fi
  echo "==> Deploying $(git rev-parse --short HEAD) ($(git log -1 --format=%s))"

  if [[ ! -f "$env_file" ]]; then
    echo "Missing $env_file (see deploy/orbit-arena.env.example)" >&2
    exit 1
  fi
  set -a
  # shellcheck disable=SC1090
  source "$env_file"
  set +a
  : "${VITE_SERVER_URL:?VITE_SERVER_URL is not set in $env_file}"

  echo "==> Installing dependencies"
  # Dev dependencies (tsc, vite, tailwind) are needed to build.
  npm ci --include=dev --no-audit --no-fund

  echo "==> Building shared, server and client"
  npm run build

  echo "==> Restarting service"
  sudo /usr/bin/systemctl restart orbit-arena

  local port="${PORT:-2567}"
  for _ in $(seq 1 20); do
    if curl -fsS "http://127.0.0.1:${port}/health" >/dev/null 2>&1; then
      echo "==> Deploy OK: server healthy on port ${port}"
      return 0
    fi
    sleep 1
  done

  echo "Server did not answer /health after restart. Recent logs:" >&2
  journalctl -u orbit-arena -n 60 --no-pager >&2 || true
  exit 1
}

main "$@"
exit
