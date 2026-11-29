#!/usr/bin/env bash
# À lancer UNE FOIS sur le serveur (Ubuntu 24.04), en administrateur :
#   sudo bash setup-server.sh
# Ajoute 2 Go de mémoire d'appoint (swap), installe Docker et les mises à jour de sécurité automatiques.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Lancez ce script avec sudo : sudo bash setup-server.sh" >&2
  exit 1
fi

# 1) Mémoire d'appoint : une petite machine (1 Go) en a besoin pour construire l'application et faire tourner PostgreSQL.
if ! swapon --show | grep -q "/swapfile"; then
  echo "Création de 2 Go de mémoire d'appoint…"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q "^/swapfile" /etc/fstab || echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

# 2) Outils de base et mises à jour de sécurité automatiques.
apt-get update -y
apt-get install -y ca-certificates curl unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

# 3) Docker (script officiel de Docker, qui installe aussi « docker compose »).
if ! command -v docker >/dev/null 2>&1; then
  echo "Installation de Docker…"
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

# 4) Autorise l'utilisateur de connexion à utiliser Docker sans sudo.
USER_NAME="${SUDO_USER:-ubuntu}"
if id "$USER_NAME" >/dev/null 2>&1; then
  usermod -aG docker "$USER_NAME"
  echo "Utilisateur $USER_NAME ajouté au groupe docker : déconnectez-vous puis reconnectez-vous."
fi

echo "Serveur prêt."
docker --version
docker compose version
free -h | sed -n '1,3p'
