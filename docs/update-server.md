# Update-Server

Das Repository ist privat, deshalb können die Apps ihre Updates nicht von GitHub laden. Ein kleiner Webserver liefert sie aus. Er braucht keine Datenbank und kennt keine Benutzer.

Die Apps lesen `https://updates.renoro.de/proxmox-app/update.json`. Diese Adresse ist fest eingebaut. Zieht der Server um, muss sie weiter funktionieren.

**Stand 30.12.2026:** Der Server läuft als CT 112 `updates` auf ac01 (192.168.178.240, Port 80), Version 0.1.0 liegt dort. Der DNS-Eintrag in Cloudflare ist angelegt. Der Proxy-Host in npmplus fehlt noch, deshalb ist die Adresse von außen noch nicht erreichbar.

## Einrichten

1. Auf ac01 einen unprivilegierten Debian-Container anlegen: 1 Kern, 512 MB RAM, 8 GB Platte, feste IP.
2. Auf dem PC einen Schlüssel zum Hochladen erzeugen: `ssh-keygen -t ed25519 -f ~/.ssh/proxmox-app-updates`
3. Den Ordner `update-server` in den Container kopieren und dort als root ausführen: `sh install.sh "<Inhalt von proxmox-app-updates.pub>"`
4. In npmplus `updates.renoro.de` auf Port 80 des Containers leiten, mit Zertifikat und HTTPS-Zwang.
5. In Cloudflare den Eintrag `updates` anlegen, wie bei `lager`.
6. Auf dem PC in `~/.ssh/config` eintragen:

```
Host proxmox-app-updates
    HostName <IP des Containers>
    User updates
    IdentityFile ~/.ssh/proxmox-app-updates
```

Danach lädt `npm run release server` die zuletzt veröffentlichte Version hoch.

## Sicherheit

- Windows installiert nur Pakete, die mit dem Schlüssel aus `signing` signiert sind. Android nimmt nur Updates mit derselben Signatur wie die installierte App. Wer den Server übernimmt, kann also keine fremde App unterschieben.
- Der Benutzer `updates` hat kein Passwort und darf nur `/srv/updates` beschreiben.
- Die Dateien sind für jeden abrufbar, der die Adresse kennt.
