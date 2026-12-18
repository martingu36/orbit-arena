#!/usr/bin/env bash
# One-time provisioning of a fresh Ubuntu 24.04 VPS for Orbit Arena.
#
#   sudo bash setup-vps.sh <domain> <api-domain> <repo-url> [email]
#
# Example:
#   sudo bash setup-vps.sh orbitarena.com api.orbitarena.com \
#       git@github.com:martingu36/orbit-arena.git yo@correo.com
#
# Safe to re-run: every step checks what already exists.
set -euo pipefail

# A fresh Ubuntu VPS runs unattended-upgrades for a while after boot; wait
# while anything holds the apt/dpkg locks instead of failing. (Matching
# process names is wrong: unattended-upgrade-shutdown idles forever.)
apt_locked() {
  if command -v fuser >/dev/null 2>&1; then
    fuser /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock >/dev/null 2>&1
  else
    pgrep -x apt-get >/dev/null || pgrep -x dpkg >/dev/null
  fi
}

wait_for_apt() {
  local waited=0
  while apt_locked; do
    if (( waited % 30 == 0 )); then echo "    waiting for another apt/dpkg process to finish (${waited}s)..."; fi
    sleep 5
    waited=$((waited + 5))
  done
}

main() {
  if [[ $EUID -ne 0 ]]; then
    echo "Run as root (sudo)." >&2
    exit 1
  fi
  if [[ $# -lt 3 ]]; then
    echo "Usage: sudo bash setup-vps.sh <domain> <api-domain> <repo-url> [email]" >&2
    exit 1
  fi

  local domain="$1" api_domain="$2" repo_url="$3" email="${4:-}"
  local app_user=deploy
  local app_dir=/opt/orbit-arena
  local conf_dir=/etc/orbit-arena
  local home="/home/${app_user}"

  echo "==> System packages"
  export DEBIAN_FRONTEND=noninteractive
  wait_for_apt
  apt-get -o DPkg::Lock::Timeout=900 update -y
  apt-get -o DPkg::Lock::Timeout=900 install -y ca-certificates curl git nginx certbot python3-certbot-nginx ufw

  if ! command -v node >/dev/null 2>&1 || [[ "$(node -v)" != v24.* ]]; then
    echo "==> Node.js 24"
    wait_for_apt
    curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
    apt-get -o DPkg::Lock::Timeout=900 install -y nodejs
  fi

  echo "==> User '${app_user}'"
  if ! id "$app_user" >/dev/null 2>&1; then
    adduser --disabled-password --gecos "" "$app_user"
  fi
  # Allow reading the service logs (deploy.sh prints them on failure).
  usermod -aG systemd-journal "$app_user"
  install -d -m 700 -o "$app_user" -g "$app_user" "${home}/.ssh"
  touch "${home}/.ssh/authorized_keys"
  # Reuse root's SSH keys so you can log in as `deploy` right away.
  if [[ ! -s "${home}/.ssh/authorized_keys" && -s /root/.ssh/authorized_keys ]]; then
    cp /root/.ssh/authorized_keys "${home}/.ssh/authorized_keys"
  fi
  chown "$app_user:$app_user" "${home}/.ssh/authorized_keys"
  chmod 600 "${home}/.ssh/authorized_keys"
  # Trust GitHub's host key for SSH clones (private repos / deploy keys).
  if ! grep -q "github.com" "${home}/.ssh/known_hosts" 2>/dev/null; then
    ssh-keyscan -t ed25519 github.com >> "${home}/.ssh/known_hosts" 2>/dev/null
    chown "$app_user:$app_user" "${home}/.ssh/known_hosts"
  fi

  echo "==> Firewall (SSH, HTTP, HTTPS only)"
  ufw allow OpenSSH
  ufw allow 'Nginx Full'
  ufw --force enable

  echo "==> Repository at ${app_dir}"
  if [[ ! -d "${app_dir}/.git" ]]; then
    install -d -o "$app_user" -g "$app_user" "$app_dir"
    sudo -u "$app_user" -H git clone "$repo_url" "$app_dir"
  fi

  echo "==> Configuration at ${conf_dir}/orbit-arena.env"
  install -d -m 750 -o root -g "$app_user" "$conf_dir"
  if [[ ! -f "${conf_dir}/orbit-arena.env" ]]; then
    sed "s|__API_DOMAIN__|${api_domain}|g" "${app_dir}/deploy/orbit-arena.env.example" \
      > "${conf_dir}/orbit-arena.env"
  fi
  chown root:"$app_user" "${conf_dir}/orbit-arena.env"
  chmod 640 "${conf_dir}/orbit-arena.env"

  echo "==> systemd service"
  install -m 644 "${app_dir}/deploy/orbit-arena.service" /etc/systemd/system/orbit-arena.service
  systemctl daemon-reload
  systemctl enable orbit-arena

  echo "==> sudo rule: '${app_user}' may restart the service only"
  echo "${app_user} ALL=(root) NOPASSWD: /usr/bin/systemctl restart orbit-arena" \
    > /etc/sudoers.d/orbit-arena
  chmod 440 /etc/sudoers.d/orbit-arena
  visudo -cf /etc/sudoers.d/orbit-arena

  echo "==> Nginx"
  sed -e "s|__API_DOMAIN__|${api_domain}|g" -e "s|__DOMAIN__|${domain}|g" \
    "${app_dir}/deploy/nginx.conf.template" > /etc/nginx/sites-available/orbit-arena
  ln -sf /etc/nginx/sites-available/orbit-arena /etc/nginx/sites-enabled/orbit-arena
  rm -f /etc/nginx/sites-enabled/default
  nginx -t
  systemctl reload nginx

  echo "==> HTTPS certificates (Let's Encrypt)"
  local email_args=(--register-unsafely-without-email)
  if [[ -n "$email" ]]; then email_args=(-m "$email"); fi
  certbot --nginx --non-interactive --agree-tos --redirect "${email_args[@]}" \
    -d "$domain" -d "$api_domain"

  echo "==> First build and start"
  # Always pull: the checkout may be left over from an earlier, interrupted run.
  sudo -u "$app_user" -H bash "${app_dir}/deploy/deploy.sh"

  echo
  echo "Done. Game: https://${domain}  Server health: https://${api_domain}/health"
}

main "$@"
