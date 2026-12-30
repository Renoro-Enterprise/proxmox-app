# Versionen

Jede Version hat einen eigenen Branch, einen ausführlichen Eintrag im Changelog und ein GitHub-Release. Das gilt auch für die kleinste Änderung.

## Ablauf

1. Branch `release/x.y.z` von der letzten Version anlegen.
2. Die Nummer in `package.json` und `src-tauri/Cargo.toml` ändern.
3. Änderungen bauen und in `CHANGELOG.md` beschreiben.
4. `npm test` ausführen, einchecken und hochladen.
5. `npm run release` baut beide Apps, legt das GitHub-Release an und lädt alles auf den Update-Server. Die Schritte gehen auch einzeln: `windows`, `android`, `github`, `server`.
   Ohne eigene Schlüssel geht dasselbe auf GitHub, siehe [Update-Server](update-server.md).
6. `git push origin release/x.y.z:main`, damit die Startseite des Repositorys die neueste Version zeigt.

Beim Hochzählen gilt: dritte Stelle für Fehlerbehebungen, zweite für neue Funktionen.

## Aufbau eines Eintrags

```
## 0.1.1 (31.12.2026)

Zwei, drei Sätze: Was ist anders und für wen ist das wichtig?

### Hinzugefügt, Geändert, Behoben, Entfernt
- Mindestens einer dieser Abschnitte, jeder mit eigener Überschrift. Diese Punkte zeigt die App im Update-Hinweis.

### Technik
- Was sich im Inneren geändert hat und warum

### Geprüft
- Was getestet wurde, und was nicht

### Bekannte Grenzen
- Was noch fehlt oder nicht geht
```

Fehlt etwas davon, bricht `npm run release` ab. Ebenso, wenn der Branch nicht zur Version passt oder nicht auf dem Stand von GitHub ist.
