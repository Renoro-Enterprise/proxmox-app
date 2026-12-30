const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { entry } = require('./changelog.cjs')

const full = `# Änderungen

## 0.2.0 (02.01.2027)

Kurz gesagt.

### Behoben
- Fehler weg

### Hinzugefügt
- Neu

### Technik
- Intern

### Geprüft
- Tests

### Bekannte Grenzen
- Keine

## 0.1.0 (01.01.2027)
`

test('GitHub bekommt alles, die App nur die Änderungen', () => {
  const { body, notes } = entry(full, '0.2.0')
  assert.equal(notes, '- Neu\n- Fehler weg')
  assert.match(body, /^Kurz gesagt\./)
  assert.match(body, /### Bekannte Grenzen\n- Keine$/)
  assert.equal(entry(full.replaceAll('\n', '\r\n'), '0.2.0').notes, notes)
})

test('Unvollständige Einträge werden abgelehnt', () => {
  assert.throws(() => entry(full, '0.3.0'), /Eintrag fehlt/)
  assert.throws(() => entry(full, '0.1.0'), /Zusammenfassung/)
  assert.throws(() => entry(full.replace(' (02.01.2027)', ''), '0.2.0'), /Datum/)
  assert.throws(() => entry(full.replace('- Tests\n', ''), '0.2.0'), /Geprüft“ ist leer/)
  assert.throws(() => entry(full.replace('### Technik\n- Intern\n', ''), '0.2.0'), /Technik“ fehlt/)
  assert.throws(() => entry(full.replace('Behoben', 'Repariert'), '0.2.0'), /Unbekannter Abschnitt/)
})

test('Der Eintrag der aktuellen Version ist vollständig', () => {
  const root = path.join(__dirname, '..')
  entry(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), require('../package.json').version)
})
