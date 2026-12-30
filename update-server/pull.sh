#!/bin/sh
# Holt das neueste GitHub-Release auf den Update-Server.
#   sh pull.sh einrichten   einmal als root im Container: fragt nach dem Zugang und startet das Abholen alle 5 Minuten
# Der Zugang ist ein Fine-grained Token, das nur den Inhalt von proxmox-app lesen darf.
set -eu

api="${API:-https://api.github.com/repos/Renoro-Enterprise/proxmox-app/releases/latest}"
target="${TARGET:-/srv/updates/proxmox-app}"
secret="${SECRET:-/etc/proxmox-app-pull.token}"

if [ "${1:-}" = einrichten ]; then
  printf 'GitHub-Token (bleibt unsichtbar): '
  stty -echo; read -r token; stty echo; echo
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y curl perl ca-certificates
  install -m 755 "$0" /usr/local/bin/proxmox-app-pull
  install -m 600 -o updates -g updates /dev/null "$secret"
  printf '%s' "$token" > "$secret"
  cat > /etc/systemd/system/proxmox-app-pull.service <<'UNIT'
[Unit]
Description=Neue Version der Proxmox App holen
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
User=updates
ExecStart=/usr/local/bin/proxmox-app-pull
UNIT
  cat > /etc/systemd/system/proxmox-app-pull.timer <<'UNIT'
[Unit]
Description=Regelmäßig nach einer neuen Version der Proxmox App sehen

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now proxmox-app-pull.timer
  systemctl start proxmox-app-pull.service || echo 'Noch nichts geholt, der Grund steht im Protokoll.'
  echo 'Fertig. Protokoll: journalctl -u proxmox-app-pull'
  exit 0
fi

# Der Zugang kommt über die Standardeingabe, sonst stünde er in der Prozessliste.
get() { printf 'header = "Authorization: Bearer %s"\n' "$(cat "$secret")" | curl --config - --fail --silent --show-error --location --retry 3 --max-time 600 "$@"; }

work="$(mktemp -d "$target/.neu.XXXXXX")"
trap 'rm -rf "$work"' EXIT
get --header 'Accept: application/vnd.github+json' --output "$work/release" "$api"

# Eine Zeile je Datei: Name, Adresse, Prüfsumme. Ohne update.json ist das Release nicht für den Server gedacht.
perl -MJSON::PP -0777 -ne '
  my $r = decode_json($_);
  my %a = map { $_->{name} => $_ } @{$r->{assets}};
  die "Das Release $r->{tag_name} hat keine update.json\n" unless $a{"update.json"};
  for (sort keys %a) {
    my $sum = ($a{$_}{digest} // "") =~ /^sha256:([0-9a-f]{64})$/ ? $1 : die "Prüfsumme fehlt: $_\n";
    die "Ungültiger Name: $_\n" unless /^\w[\w.-]*$/;
    print "$_ $a{$_}{url} $sum\n";
  }' "$work/release" > "$work/list"

sum="$(sed -n 's/^update\.json .* //p' "$work/list")"
if [ -f "$target/update.json" ] && [ "$(sha256sum < "$target/update.json" | cut -d' ' -f1)" = "$sum" ]; then exit 0; fi

mkdir "$work/files"
while read -r name url sum; do
  get --header 'Accept: application/octet-stream' --output "$work/files/$name" "$url" < /dev/null
  [ "$(sha256sum < "$work/files/$name" | cut -d' ' -f1)" = "$sum" ] || { echo "Beschädigt: $name" >&2; exit 1; }
done < "$work/list"

# update.json kommt zuletzt, sonst böte der Server Dateien an, die noch fehlen.
chmod 644 "$work/files"/*
mv "$work/files/update.json" "$work/update.json"
mv "$work/files"/* "$target/"
mv "$work/update.json" "$target/update.json"
echo "Neue Version geholt: $(grep -o '"version": *"[^"]*"' "$target/update.json")"
