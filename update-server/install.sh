#!/bin/sh
# Richtet den Update-Server in einem frischen Debian-Container ein. Als root im Container ausführen:
#   sh install.sh "ssh-ed25519 AAAA... name"
# Der Schlüssel gehört dem PC, der neue Versionen hochlädt. Mehrfaches Ausführen ist erlaubt.
set -eu

key="${1:?Der öffentliche SSH-Schlüssel fehlt}"
case "$key" in ssh-ed25519\ *|ssh-rsa\ *|ecdsa-*) ;; *) echo "Das ist kein öffentlicher SSH-Schlüssel" >&2; exit 1 ;; esac
cd "$(dirname "$0")"

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y nginx openssh-server

# Eigener Benutzer ohne Passwort, der nur den Ordner mit den Updates beschreiben darf.
id updates >/dev/null 2>&1 || useradd --create-home --shell /bin/sh updates
install -d -m 755 -o updates -g updates /srv/updates /srv/updates/proxmox-app
install -d -m 700 -o updates -g updates /home/updates/.ssh
printf 'restrict %s\n' "$key" > /home/updates/.ssh/authorized_keys
chown updates:updates /home/updates/.ssh/authorized_keys
chmod 600 /home/updates/.ssh/authorized_keys

install -m 644 nginx.conf /etc/nginx/sites-available/updates
ln -sf /etc/nginx/sites-available/updates /etc/nginx/sites-enabled/updates
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx ssh
systemctl reload nginx
echo "Fertig. Der Server zeigt Dateien aus /srv/updates auf Port 80."
