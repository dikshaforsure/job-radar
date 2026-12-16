#!/usr/bin/env bash
# One-time setup of a fresh Oracle A1 VM (Ubuntu 24.04, arm64). Run as root:
#   sudo bash bootstrap.sh
# Leaves: Docker, a `deploy` user, hardened SSH, automatic security updates, fail2ban,
# /opt/jobradar, and a nightly backup timer. Opens no inbound ports (Cloudflare Tunnel dials out).
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get -y upgrade
apt-get -y install ca-certificates curl gnupg unattended-upgrades fail2ban rclone
dpkg-reconfigure -f noninteractive unattended-upgrades

# Docker Engine from Docker's own repository.
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
cat > /etc/docker/daemon.json <<'JSON'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "5" }, "live-restore": true }
JSON
systemctl restart docker

# Deploy user: SSH key from the default `ubuntu` user, Docker access, no password.
id deploy >/dev/null 2>&1 || useradd -m -s /bin/bash -G docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
if [[ -f /home/ubuntu/.ssh/authorized_keys ]]; then
  install -m 600 -o deploy -g deploy /home/ubuntu/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
fi

# SSH: keys only, no root login.
cat > /etc/ssh/sshd_config.d/10-jobradar.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
X11Forwarding no
MaxAuthTries 3
CONF
systemctl reload ssh

# App directory.
install -d -m 750 -o deploy -g deploy /opt/jobradar /opt/jobradar/scripts /opt/jobradar/alloy

# Nightly backup at 21:30 UTC (03:00 IST).
cat > /etc/systemd/system/jobradar-backup.service <<'UNIT'
[Unit]
Description=Job Radar Postgres backup to R2
After=docker.service
[Service]
Type=oneshot
User=deploy
ExecStart=/opt/jobradar/scripts/backup.sh
UNIT
cat > /etc/systemd/system/jobradar-backup.timer <<'UNIT'
[Unit]
Description=Nightly Job Radar backup
[Timer]
OnCalendar=*-*-* 21:30:00 UTC
Persistent=true
RandomizedDelaySec=10m
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now jobradar-backup.timer

cat <<'NEXT'
Done. Next steps (deploy/README.md has the details):
  1. As deploy: put .env and backup.env in /opt/jobradar (chmod 600).
  2. As deploy: docker login ghcr.io  (a token with read:packages)
  3. Push to main, or run ./scripts/deploy.sh <tag> by hand.
Optional: install Tailscale and restrict SSH to the tailnet (README, "SSH over Tailscale").
NEXT
