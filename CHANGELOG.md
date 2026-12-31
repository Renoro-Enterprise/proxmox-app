# Änderungen

Jede Version steht hier ausführlich, auch die kleinste. Der Eintrag erscheint so auch bei den GitHub-Releases. Ohne vollständigen Eintrag bricht die Veröffentlichung ab, siehe [docs/versionen.md](docs/versionen.md).

## 0.6.1 (31.12.2026)

Wichtig für alle, die eigene Rollen bearbeiten: In 0.6.0 löschte „Speichern“ ohne Änderung alle Rechte der Rolle.

### Behoben
- Eine eigene Rolle verliert ihre Rechte nicht mehr, wenn man sie ohne Änderung speichert
- Wer nur einzelne Gruppen verwalten darf, kann Benutzer wieder bearbeiten, ohne dass andere Gruppen still verloren gehen
- Verschwindet ein Gast, während einer seiner Tabs offen ist, erscheint die Übersicht statt einer leeren Seite

### Technik
- Proxmox leert die Rechte einer Rolle, wenn die Anfrage keine nennt, und verlangt von eingeschränkten Admins die Gruppen. Solche Felder sendet das Formular jetzt immer mit
- Beim Bau auf GitHub liegen die Schlüssel zum Signieren erst direkt vor dem Bauen bereit. Der Baustein für den Zwischenspeicher ist auf einen festen Stand gesetzt

### Geprüft
- Automatische Tests, neu auch für das, was ein Formular sendet
- Die Anfragen beim Speichern von Rolle und Benutzer und das Verschwinden eines Gasts mit Beispieldaten
- Das Verhalten von Proxmox im Quellcode nachgelesen
- Nicht geprüft: ein echter Proxmox

### Bekannte Grenzen
- Gehört ein Benutzer auch zu Gruppen, die ein eingeschränkter Admin nicht verwalten darf, lehnt Proxmox das Speichern ab
- Sonst dieselben wie in 0.6.0

## 0.6.0 (30.12.2026)

Benutzer und Rechte lassen sich jetzt in der App verwalten, und die Community-Scripts sind eingebaut: App aussuchen, einstellen, installieren.

### Hinzugefügt
- Datacenter: Benutzer, Gruppen, Rollen, Berechtigungen, API-Tokens und Realms ansehen, anlegen, ändern und löschen
- Passwörter für Benutzer in den Realms pve und pam ändern
- LDAP, Active Directory und OpenID Connect als Realm einrichten, LDAP und Active Directory abgleichen
- Knoten: über 800 Scripts von community-scripts.org mit Suche, Art und Kategorie. Bei Containern lassen sich Hostname, Kerne, Speicher, Festplatte, Speicherort und Netzwerk vorher einstellen

### Geändert
- Fehlt eine Berechtigung, nennt die App den Pfad und das Recht, sofern Proxmox es mitteilt
- Bei falschen Angaben steht dabei, welches Feld gemeint ist

### Technik
- Der allgemeine Befehl im Rust-Teil lässt jetzt auch die Verwaltung unter access durch. Tickets, OpenID-Anmeldung und zweiter Faktor bleiben gesperrt
- Der Katalog liegt als `src/scripts.json` in der App. `node build/scripts.cjs` erneuert ihn aus dem GitHub-Projekt der Community-Scripts (MIT-Lizenz). Ausgeführt wird immer das aktuelle Script von dort
- Die App tippt den Befehl in die Shell des Knotens und zeigt ihn vorher an. Eingaben sind so maskiert, dass sie keine eigenen Befehle einschleusen können
- Neue Versionen kann jetzt auch GitHub bauen und signieren. Der Update-Server holt sie sich dann selbst ab
- Gelöscht wird erst, wenn der Name eingetippt ist. Einzelne Berechtigungen brauchen nur eine Rückfrage

### Geprüft
- Automatische Tests, auch dass Tickets und zweiter Faktor gesperrt bleiben und Eingaben keine Befehle einschleusen
- Alle Angaben, die die neuen Ansichten senden, gegen die offizielle Beschreibung der Proxmox-Schnittstelle
- Alle neuen Ansichten mit Beispieldaten, die wichtigsten auch in Desktop- und Handygröße
- Nicht geprüft: Rechteverwaltung und Scripts an einem echten Proxmox, die gebaute Windows-App, die APK und der Bau auf GitHub

### Bekannte Grenzen
- Scripts laufen nur mit der Anmeldung als root@pam. Schließt sich die App oder bricht die Verbindung ab, bricht auch das Script ab
- Zusätze, die in einen bestehenden Container gehören, fehlen im Katalog
- Der zweite Faktor von Benutzern lässt sich noch nicht verwalten, bei Realms nur Kommentar und Vorauswahl ändern
- Noch nicht in der App: VMs und Container anlegen oder löschen, Hardware ändern, Klonen und Migrieren, Wiederherstellen, Firewall, HA, Netzwerk, Updates der Knoten

## 0.5.0 (30.12.2026)

Die App hat jetzt eine Konsole. VMs zeigen ihren Bildschirm, Container und Knoten ein Terminal, wie im Webpanel.

### Hinzugefügt
- Konsole für VMs mit Bildschirm (noVNC), Tastatur-Knopf für das Handy und Strg+Alt+Entf
- Terminal für Container und als Shell für Knoten (xterm), mit Knöpfen für Esc, Tab, Strg+C und die Pfeiltasten
- Verbindung neu aufbauen, wenn sie abbricht

### Technik
- Der Rust-Teil öffnet den WebSocket zu Proxmox und reicht die Daten durch, mit derselben Zertifikatsprüfung und Anmeldung wie sonst
- Die Oberfläche bekommt nur das einmalige Ticket der Konsole, nicht das der Anmeldung
- Neue Pakete: noVNC, xterm, tokio-tungstenite

### Geprüft
- Automatische Tests, auch Anmeldung und Datenweg der Konsole gegen einen nachgestellten Server
- Die Windows-App gegen ein nachgestelltes Proxmox: Terminal mit Tippen und Sondertasten, VM-Bildschirm und Eingabe, Trennen beim Schließen
- Nicht geprüft: die Konsole an einem echten Proxmox und auf einem Handy

### Bekannte Grenzen
- Eine Konsole gleichzeitig
- Die Shell eines Knotens braucht entsprechende Rechte, etwa root@pam
- Auf manchen Handy-Tastaturen können Eingaben mit Wortvorschlägen im Terminal doppelt ankommen
- Noch nicht in der App: VMs und Container anlegen oder löschen, Hardware ändern, Klonen und Migrieren, Wiederherstellen, Firewall, Benutzer und Rechte, HA, Netzwerk, Updates der Knoten

## 0.4.0 (30.12.2026)

Mehr vom Webpanel in der App: Verlaufsdiagramme, Konfiguration, Snapshots, Sicherungen, Aufgabenprotokolle und die wichtigsten Werkzeuge für Knoten. Außerdem ist das Scrollen am Handy repariert.

### Hinzugefügt
- VMs und Container: Verlauf von CPU, Arbeitsspeicher und Netzwerk über Stunde, Tag oder Woche
- Konfiguration ansehen, Name, Kerne, Speicher, Autostart und Notizen ändern
- Snapshots erstellen, zurücksetzen und löschen
- Sicherungen ansehen und sofort starten
- Aufgabenprotokoll lesen, mit einem Tipp auf die Aufgabe
- Knoten: Speicherbelegung, Dienste neu starten, Systemprotokoll, neu starten und herunterfahren

### Behoben
- Am Handy scrollt die Seite jetzt als Ganzes. Vorher gab es mehrere kleine Scrollflächen ineinander, die ruckelten

### Technik
- Ein allgemeiner Befehl im Rust-Teil, der nur Pfade unter nodes, cluster und storage durchlässt. Konten und Tickets sind damit von der Oberfläche aus nicht erreichbar
- Beim Speichern gehen nur geänderte Werte an Proxmox, mit Prüfsumme gegen Überschreiben fremder Änderungen
- Der Weichzeichner ist am Handy abgeschaltet

### Geprüft
- Automatische Tests, auch dass Konten über den allgemeinen Befehl nicht erreichbar sind
- Alle neuen Ansichten mit Beispieldaten in Desktop- und Handygröße
- Die Windows-App gegen ein nachgestelltes Proxmox
- Nicht geprüft: die neuen Ansichten an einem echten Proxmox und das Scrollen auf einem echten Handy

### Bekannte Grenzen
- Noch nicht in der App: Konsole, VMs und Container anlegen oder löschen, Hardware ändern, Klonen und Migrieren, Wiederherstellen, Firewall, Benutzer und Rechte, HA, Netzwerk, Updates der Knoten

## 0.3.1 (30.12.2026)

Behebt die Anmeldung an Servern auf Port 443, etwa hinter einem Proxy im Internet. Wer so verbindet, konnte sich in 0.2.0 und 0.3.0 nicht anmelden.

### Behoben
- Bei einer Adresse mit :443 ging die Anmeldung an Port 8006 und endete mit „Der Server antwortet nicht“

### Technik
- Die normalisierte Adresse behält :443, damit sie beim zweiten Durchlauf gleich bleibt

### Geprüft
- Automatische Tests, auch dass jede Adresse nach zweimaligem Normalisieren gleich bleibt
- Die Windows-App gegen den echten Server über Port 443 mit einem erfundenen Benutzer: Realm-Liste und Ablehnung kommen an
- Die Windows-App gegen ein nachgestelltes Proxmox
- Nicht geprüft: eine erfolgreiche Anmeldung am echten Proxmox und die APK auf einem Handy

### Bekannte Grenzen
- Wie bei 0.2.0

## 0.3.0 (30.12.2026)

Die Oberfläche fühlt sich jetzt ruhiger und flüssiger an, im Stil von Apple mit dem Orange von Proxmox. Der Aufbau bleibt wie im Proxmox-Panel. Wenn ein Server nicht antwortet, sagt die App jetzt genauer, woran es liegen kann.

### Geändert
- Neue Optik: runde Flächen, Systemschrift, größere Knöpfe, hell und dunkel
- Weiche Übergänge beim Wechseln zwischen Baum und Übersicht, bei Fenstern und Knöpfen. Wer Animationen im System abgeschaltet hat, sieht keine

### Behoben
- Bei „Der Server antwortet nicht“ fragt die App jetzt, ob er eingeschaltet und erreichbar ist
- Meldet Cloudflare, dass es den Server nicht erreicht (Fehler 520 bis 524), steht das im Klartext da

### Technik
- Übergänge nur mit CSS, keine zusätzliche Bibliothek
- Verbindung und Logik laufen wie bisher in Rust

### Geprüft
- Automatische Tests
- Oberfläche mit Beispieldaten in Desktop- und Handygröße
- Die Windows-App aus dem Release-Build gegen ein nachgestelltes Proxmox
- Nicht geprüft: ein echtes Proxmox und die APK auf einem Handy

### Bekannte Grenzen
- Wie bei 0.2.0

## 0.2.0 (30.12.2026)

Die Anmeldung läuft jetzt wie im Proxmox-Panel mit Benutzername, Passwort und Realm statt mit API-Token. Die Oberfläche ist komplett neu und so aufgebaut wie die von Proxmox VE. Wer 0.1.0 benutzt hat, meldet sich einmal neu an.

### Hinzugefügt
- Anmeldung mit Benutzername, Passwort und Realm, die Realms kommen vom Server
- Zweiter Faktor: Code aus der Authenticator-App
- Serveransicht als Baum mit Datacenter, Knoten, VMs und Containern
- Übersicht mit CPU-Last, Arbeitsspeicher, Festplatte und Laufzeit für Knoten, VMs und Container
- Aufgabenprotokoll des Clusters am unteren Rand

### Geändert
- Neue Oberfläche im Aufbau und Stil von Proxmox VE, hell und dunkel
- Am Handy zeigt die App erst den Baum, nach der Auswahl die Übersicht. Die Zurück-Taste führt zum Baum
- „Sofort stoppen“ ist jetzt ein eigener Knopf „Stopp“ mit Rückfrage

### Entfernt
- Anmeldung mit Token-ID und Secret

### Technik
- Anmeldung über `/access/ticket`. Das Passwort wird nicht gespeichert, nur das Ticket (unter Windows mit DPAPI verschlüsselt)
- Die App erneuert das Ticket stündlich und beim Start. War sie länger als zwei Stunden zu, meldet man sich neu an
- Vor der Zustimmung zum Zertifikat wird weiterhin nichts Geheimes gesendet
- Symbole aus lucide-react

### Geprüft
- Automatische Tests für Anmeldung, falsches Passwort, zweiten Faktor, Ticket-Erneuerung, CSRF-Schutz, Zertifikatsprüfung und Einstellungen
- Oberfläche mit Beispieldaten in Desktop- und Handygröße
- Die Windows-App aus dem Release-Build gegen ein nachgestelltes Proxmox
- Nicht geprüft: ein echtes Proxmox, die APK auf einem Handy und der Installer

### Bekannte Grenzen
- Als zweiter Faktor geht nur der Authenticator-Code, keine Sicherheitsschlüssel und keine Wiederherstellungscodes
- Nur ein Server oder Cluster gleichzeitig
- SSH-Terminal, Dateitransfer und Konsole fehlen noch

## 0.1.0 (30.12.2026)

Die erste Version. Sie verbindet sich mit einem Proxmox-Server, zeigt alle VMs und Container und schaltet sie ein und aus. Eine Codebasis liefert die Windows-App und die Android-APK.

### Hinzugefügt
- Verbindung zu einem Proxmox-Server oder Cluster über Adresse und API-Token
- Anleitung in der App, wie man das Token in Proxmox anlegt
- Selbst ausgestellte Zertifikate: Die App zeigt beim ersten Verbinden den Fingerabdruck und akzeptiert danach nur noch genau dieses Zertifikat
- Liste aller VMs und Container, sortiert nach Knoten, mit Status, CPU und RAM. Sie aktualisiert sich alle 5 Sekunden
- Starten, Neustart, Herunterfahren und sofortiges Stoppen. Vor Neustart und Ausschalten fragt die App nach
- Meldungen von Proxmox stehen direkt bei der betroffenen VM, etwa wenn ein Start fehlschlägt
- Updates in der App: Sie sucht beim Start und danach stündlich, zeigt die Änderungen und installiert auf Knopfdruck
- Helles und dunkles Design nach der Einstellung des Geräts

### Technik
- Tauri 2 mit Rust, Oberfläche in React und TypeScript, für Windows und Android derselbe Code
- Alle Anfragen an Proxmox laufen im Rust-Teil. Die Oberfläche bekommt das Secret nach dem Verbinden nicht zurück
- Vor der Zustimmung zum Zertifikat wird kein Token gesendet. Weiterleitungen folgt die App nicht, unverschlüsselte Adressen lehnt sie ab
- Windows verschlüsselt das Secret für den angemeldeten Benutzer (DPAPI). Auf Android liegt es unverschlüsselt im privaten Speicher der App, Sicherungen sind abgeschaltet
- Nach einem Auftrag wartet die App, bis die Proxmox-Aufgabe beendet ist, höchstens vier Minuten
- Windows-Updates sind signiert und werden vor der Installation geprüft. Android prüft die Signatur der APK selbst
- Adresse für Updates: `https://updates.renoro.de/proxmox-app/update.json`

### Geprüft
- Automatische Tests für Adressen, Zertifikatsprüfung, Aufträge, verschlüsselte Einstellungen, Versionsvergleich und Changelog
- Die Windows-App aus dem Release-Build gegen ein nachgestelltes Proxmox: Fingerabdruck, falsches Secret, Liste, Starten, Herunterfahren, Neuladen und Trennen
- Ein falsch signiertes Update wird abgelehnt (Testbuild)
- Signatur und Berechtigungen der APK
- Nicht geprüft: ein echtes Proxmox, die Installation mit dem Installer, die APK auf einem Handy und ein vollständiges Update über den Update-Server

### Bekannte Grenzen
- Nur ein Server oder Cluster gleichzeitig
- SSH-Terminal, Dateitransfer und Konsole fehlen noch
- Android lädt Updates über den Browser, die Installation muss man dort bestätigen
- Die Windows-App hat kein Herausgeber-Zertifikat, Windows warnt deshalb bei der ersten Installation
