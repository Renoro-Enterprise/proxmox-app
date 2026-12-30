# Proxmox App

Proxmox verwalten auf PC und Handy. Die App spricht direkt mit deinem Server, ohne Cloud und ohne Konto.

Sie zeigt Knoten, VMs und Container im Aufbau des Proxmox-Panels, schaltet sie ein und aus und verwaltet Konfiguration, Snapshots, Sicherungen, Dienste, Benutzer und Rechte. Apps installiert sie über die [Community-Scripts](https://community-scripts.org). Was noch fehlt, steht im Changelog unter „Bekannte Grenzen“. Alle Änderungen stehen im [Changelog](CHANGELOG.md).

## Herunterladen

Windows-Installer und Android-APK liegen bei den [Releases](https://github.com/Renoro-Enterprise/proxmox-app/releases/latest).

## Verbinden

1. In der App die Adresse deines Proxmox eintragen. Ohne Portangabe gilt 8006.
2. Den angezeigten Fingerabdruck mit dem in Proxmox vergleichen: Knoten, System, Zertifikate.
3. Mit Benutzername, Passwort und Realm anmelden, wie im Panel.

## Entwickeln

Nötig sind Node 20, Rust und für Android das SDK 36 mit NDK 27. `ANDROID_HOME` und `NDK_HOME` müssen gesetzt sein.

| Befehl | Zweck |
|---|---|
| `npm install` | Pakete holen |
| `npm run dev` | Oberfläche im Browser mit Beispieldaten |
| `npm run desktop` | Windows-App im Entwicklungsmodus |
| `npm test` | alle Tests |
| `node build/scripts.cjs` | Katalog der Community-Scripts erneuern |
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
