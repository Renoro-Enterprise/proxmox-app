# Proxmox App

Proxmox verwalten auf PC und Handy. Die App spricht direkt mit deinem Server, ohne Cloud und ohne Konto.

Version 0.1.0 zeigt VMs und Container und schaltet sie ein und aus. SSH-Terminal und Dateitransfer sind als Nächstes geplant. Alle Änderungen stehen im [Changelog](CHANGELOG.md).

## Herunterladen

Windows-Installer und Android-APK liegen bei den [Releases](https://github.com/Renoro-Enterprise/proxmox-app/releases/latest).

## Verbinden

1. In Proxmox unter Rechenzentrum, Berechtigungen, API-Token ein Token anlegen und das Secret kopieren.
2. Dem Token unter Berechtigungen auf `/` die Rolle `PVEVMUser` geben. Für die Auslastung der Knoten zusätzlich `PVEAuditor`.
3. In der App Adresse, Token-ID und Secret eintragen. Ohne Portangabe gilt 8006.
4. Den angezeigten Fingerabdruck mit dem in Proxmox vergleichen: Knoten, System, Zertifikate.

## Entwickeln

Nötig sind Node 20, Rust und für Android das SDK 36 mit NDK 27. `ANDROID_HOME` und `NDK_HOME` müssen gesetzt sein.

| Befehl | Zweck |
|---|---|
| `npm install` | Pakete holen |
| `npm run dev` | Oberfläche im Browser mit Beispieldaten |
| `npm run desktop` | Windows-App im Entwicklungsmodus |
| `npm test` | alle Tests |
| `npm run release windows` | Installer bauen |
| `npm run release android` | APK bauen |

## Aufbau

| Ordner | Inhalt |
|---|---|
| `src` | Oberfläche |
| `src-tauri/src` | Proxmox-Verbindung, Zertifikate, Einstellungen, Updates |
| `src-tauri/gen/android` | Android-Projekt |
| `build` | Veröffentlichung und Prüfung des Changelogs |
| `update-server` | Einrichtung des Update-Servers |
| `docs` | [Versionen](docs/versionen.md), [Update-Server](docs/update-server.md) |

Der Ordner `signing` enthält die Schlüssel für Updates und fehlt im Repository. Ohne ihn lassen sich installierte Apps nicht mehr aktualisieren, also unbedingt sichern.
