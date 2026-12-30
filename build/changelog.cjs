// Liest den Eintrag einer Version aus CHANGELOG.md. Unvollständige Einträge werden abgelehnt,
// damit keine Version ohne ausführliche Beschreibung erscheint, auch die kleinste nicht.
const CHANGES = ['Hinzugefügt', 'Geändert', 'Behoben', 'Entfernt']
const REQUIRED = ['Technik', 'Geprüft', 'Bekannte Grenzen']

function entry(text, version) {
  const part = text.replace(/\r\n/g, '\n').split(/^## /m).slice(1).find((p) => p.split(/\s/, 1)[0] === version)
  const fail = (reason) => { throw new Error(`CHANGELOG.md, ${version}: ${reason}`) }
  if (!part) fail('Der Eintrag fehlt')
  const [head, ...rest] = part.split(/^### /m)
  const summary = head.split('\n').slice(1).join('\n').trim()
  const sections = new Map(rest.map((section) => {
    const [title, ...lines] = section.split('\n')
    return [title.trim(), lines.filter((line) => line.startsWith('- '))]
  }))
  if (!/\(\d{2}\.\d{2}\.\d{4}\)/.test(head.split('\n')[0])) fail('Das Datum fehlt, etwa (30.12.2026)')
  if (!summary) fail('Die Zusammenfassung unter der Überschrift fehlt')
  for (const title of sections.keys()) if (![...CHANGES, ...REQUIRED].includes(title)) fail(`Unbekannter Abschnitt „${title}“`)
  for (const [title, points] of sections) if (!points.length) fail(`„${title}“ ist leer`)
  for (const title of REQUIRED) if (!sections.has(title)) fail(`Der Abschnitt „${title}“ fehlt`)
  const notes = CHANGES.flatMap((title) => sections.get(title) ?? [])
  if (!notes.length) fail(`Mindestens einer dieser Abschnitte muss dabei sein: ${CHANGES.join(', ')}`)
  // body steht bei GitHub, notes zeigt die App im Update-Hinweis.
  return { body: part.split('\n').slice(1).join('\n').trim(), notes: notes.join('\n') }
}

module.exports = { entry }
