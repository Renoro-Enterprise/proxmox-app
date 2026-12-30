# Update-Server

Das Repository ist privat, deshalb können die Apps ihre Updates nicht von GitHub laden. Ein kleiner Webserver liefert sie aus. Er braucht keine Datenbank und kennt keine Benutzer.

Die Apps lesen `https://updates.renoro.de/proxmox-app/update.json`. Diese Adresse ist fest eingebaut. Zieht der Server um, muss sie weiter funktionieren.

**Stand 30.12.2026:** Eingerichtet und erreichbar. CT 112 `updates` auf ac01 (192.168.178.240, Port 80), davor npmplus mit Zertifikat und Cloudflare.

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

## Veröffentlichen über GitHub

So braucht niemand Schlüssel oder Werkzeuge auf dem eigenen PC. GitHub baut und signiert beide Apps und legt das Release an, der Container holt es sich innerhalb von etwa 5 Minuten selbst.

**Einmal: Schlüssel hinterlegen.** Das macht, wer den Ordner `signing` hat, im Projektordner in PowerShell:

```powershell
Get-Content -Raw signing\updater.key | gh secret set UPDATER_KEY
Get-Content -Raw signing\updater.properties | gh secret set UPDATER_PROPERTIES
Get-Content -Raw signing\keystore.properties | gh secret set KEYSTORE_PROPERTIES
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\signing\proxmox-app.keystore")) | gh secret set KEYSTORE_BASE64
```

**Einmal: Container einrichten.**

1. Auf GitHub ein Fine-grained Token anlegen: Resource owner Renoro-Enterprise, nur das Repository proxmox-app, nur Contents mit Read-only. Läuft es ab, holt der Container nichts mehr.
2. `update-server/pull.sh` in den Container kopieren und dort als root `sh pull.sh einrichten` ausführen. Es fragt nach dem Token.

**Jede Version:** auf GitHub unter Actions „Veröffentlichen“ öffnen, Run workflow wählen und den Branch `release/x.y.z` angeben. Der Ablauf muss dafür auch auf `main` liegen.

Ob das Abholen klappt, zeigt im Container `journalctl -u proxmox-app-pull`.

## Sicherheit

- Windows installiert nur Pakete, die mit dem Schlüssel aus `signing` signiert sind. Android nimmt nur Updates mit derselben Signatur wie die installierte App. Wer den Server übernimmt, kann also keine fremde App unterschieben.
- Der Benutzer `updates` hat kein Passwort und darf nur `/srv/updates` beschreiben.
- Die Schlüssel liegen bei GitHub als Secrets und lassen sich dort nicht mehr auslesen. Wer Schreibrechte am Repository hat, könnte sie aber über einen eigenen Ablauf abgreifen.
- Das Token im Container kann nur dieses Repository lesen.
- Die Dateien sind für jeden abrufbar, der die Adresse kennt.
