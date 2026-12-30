// Baut beide Apps und veröffentlicht sie auf GitHub und dem Update-Server.
// node build/release.cjs [windows|android|github|server], ohne Angabe alles nacheinander.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { entry } = require('./changelog.cjs')

const repo = 'Renoro-Enterprise/proxmox-app'
const site = 'https://updates.renoro.de/proxmox-app'
// Der Name steht in ~/.ssh/config, siehe docs/update-server.md.
const host = 'proxmox-app-updates'
const folder = '/srv/updates/proxmox-app'

const root = path.join(__dirname, '..')
const { version } = require('../package.json')
const branch = `release/${version}`
const out = path.join(root, 'release')
const exe = `Proxmox-App-${version}-Setup.exe`
const apk = `Proxmox-App-${version}.apk`
const exeBuilt = path.join(root, 'src-tauri/target/release/bundle/nsis', `Proxmox App_${version}_x64-setup.exe`)
const apkBuilt = path.join(root, 'src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk')

const secret = (file) => fs.readFileSync(path.join(root, 'signing', file), 'utf8').trim()
const run = (command, ...args) => execFileSync(command, args, { cwd: root, stdio: 'inherit' })
const ask = (command, ...args) => execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim()
const tauri = (args, env = {}) => execFileSync(process.execPath, [path.join(root, 'node_modules/@tauri-apps/cli/tauri.js'), ...args],
  { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })

function described() {
  const cargo = fs.readFileSync(path.join(root, 'src-tauri/Cargo.toml'), 'utf8').match(/^version = "(.+)"/m)[1]
  if (cargo !== version) throw new Error(`package.json hat ${version}, Cargo.toml hat ${cargo}`)
  return entry(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), version)
}

const steps = {
  windows: () => tauri(['build'], {
    TAURI_SIGNING_PRIVATE_KEY: secret('updater.key'),
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: secret('updater.properties').replace('password=', ''),
  }),
  android() {
    // Ohne Schlüssel entstünde eine APK, die sich nicht installieren lässt.
    secret('keystore.properties')
    tauri(['android', 'build', '--apk', '--target', 'aarch64', '--target', 'armv7'])
  },
  // Legt die Dateien in release/ ab und veröffentlicht sie bei GitHub samt ausführlicher Beschreibung.
  github() {
    const { body, notes } = described()
    if (ask('git', 'branch', '--show-current') !== branch) throw new Error(`Version ${version} gehört auf den Branch ${branch}`)
    if (ask('git', 'status', '--porcelain')) throw new Error('Es gibt Änderungen, die noch nicht eingecheckt sind')
    ask('git', 'fetch', 'origin', branch)
    if (ask('git', 'rev-parse', 'HEAD') !== ask('git', 'rev-parse', `origin/${branch}`)) throw new Error(`${branch} ist nicht auf dem Stand von GitHub`)

    fs.rmSync(out, { recursive: true, force: true })
    fs.mkdirSync(out)
    fs.copyFileSync(exeBuilt, path.join(out, exe))
    fs.copyFileSync(apkBuilt, path.join(out, apk))
    fs.writeFileSync(path.join(out, 'notes.md'), body)
    fs.writeFileSync(path.join(out, 'update.json'), JSON.stringify({
      version,
      notes,
      platforms: { 'windows-x86_64': { signature: fs.readFileSync(`${exeBuilt}.sig`, 'utf8'), url: `${site}/${exe}` } },
      android: { url: `${site}/${apk}` },
    }, null, 2))

    run('gh', 'release', 'create', `v${version}`, `release/${exe}`, `release/${apk}`, 'release/update.json', '--repo', repo, '--target', branch,
      '--title', `Proxmox App ${version}`, '--notes-file', 'release/notes.md')
  },
  // Lädt, was der Schritt github abgelegt hat, auf den Update-Server.
  server() {
    const built = JSON.parse(fs.readFileSync(path.join(out, 'update.json'), 'utf8')).version
    if (built !== version) throw new Error(`In release/ liegt ${built}, nicht ${version}`)
    // update.json kommt zuletzt und auf einen Schlag, sonst böte der Server Dateien an, die noch hochladen.
    run('scp', `release/${exe}`, `release/${apk}`, `${host}:${folder}/`)
    run('scp', 'release/update.json', `${host}:${folder}/update.json.neu`)
    run('ssh', host, `mv ${folder}/update.json.neu ${folder}/update.json`)
  },
}

const wanted = process.argv[2]
if (wanted && !Object.hasOwn(steps, wanted)) throw new Error(`Unbekannter Schritt: ${wanted}`)
described()
for (const step of wanted ? [wanted] : Object.keys(steps)) steps[step]()
