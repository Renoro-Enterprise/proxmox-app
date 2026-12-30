// Erneuert den Katalog der Community-Scripts in src/scripts.json: node build/scripts.cjs
// Die Datenbank des Projekts gibt ohne Anmeldung nichts heraus, deshalb kommen die Angaben aus den Scripts selbst.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// Nur, was auf einen Proxmox-Knoten gehört: keine Werkzeuge für PBS, PMG und PDM, und Zusätze nur, wenn sie vom Knoten aus arbeiten.
const wanted = (file) => /^(ct|vm|turnkey)\/[\w.-]+\.sh$/.test(file)
  || (/^tools\/pve\/[\w.-]+\.sh$/.test(file) && !/\/(pbs|post-(pbs|pmg|pdm|install))/.test(file))
  || /^tools\/addon\/(add-[\w.-]+|all-templates)\.sh$/.test(file)

function describe(file, text) {
  const slug = path.basename(file, '.sh')
  const name = (file.startsWith('tools/') ? undefined : text.match(/^APP="([^"$]+)"/m)?.[1]) ?? (slug[0].toUpperCase() + slug.slice(1)).replace(/-/g, ' ')
  const tags = (text.match(/^var_tags="\$\{var_tags:-([^}]*)\}"/m)?.[1] ?? '').split(/[;,]/).map((tag) => tag.trim()).filter(Boolean)
  const source = text.match(/^# Source: (https:\/\/[^\s|]+)/m)?.[1]
  return { path: file, name, tags, source }
}

module.exports = { wanted, describe }

if (require.main === module) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'scripts-'))
  try {
    execFileSync('git', ['clone', '--quiet', '--depth', '1', 'https://github.com/community-scripts/ProxmoxVE', folder], { stdio: 'inherit' })
    const files = execFileSync('git', ['ls-files'], { cwd: folder, encoding: 'utf8' }).split('\n').filter(wanted)
    const scripts = files.map((file) => describe(file, fs.readFileSync(path.join(folder, file), 'utf8'))).sort((a, b) => a.name.localeCompare(b.name, 'de'))
    if (scripts.length < 100) throw new Error(`Nur ${scripts.length} Scripts gefunden, das Projekt ist wohl anders aufgebaut`)
    fs.writeFileSync(path.join(__dirname, '../src/scripts.json'), `[\n${scripts.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`)
    console.log(`${scripts.length} Scripts`)
  } finally {
    fs.rmSync(folder, { recursive: true, force: true })
  }
}
