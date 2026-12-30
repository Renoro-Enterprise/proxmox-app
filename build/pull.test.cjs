const assert = require('node:assert')
const { execFile, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const test = require('node:test')
const { promisify } = require('node:util')

const skip = spawnSync('sh', ['-c', 'perl -MJSON::PP -e 1 && curl --version && sha256sum --version']).status !== 0 && 'sh, perl oder curl fehlen'

test('Der Update-Server holt nur vollständige Releases', { skip }, async () => {
  const folder = fs.mkdtempSync(path.join(__dirname, '.pull-'))
  const target = path.join(folder, 'srv')
  fs.mkdirSync(target)
  fs.writeFileSync(path.join(folder, 'token'), 'geheim')
  let files = {}, broken = '', asked = []
  const server = http.createServer((request, response) => {
    asked.push(request.url)
    if (request.headers.authorization !== 'Bearer geheim') return response.writeHead(401).end()
    const name = request.url.slice(1)
    if (name !== 'latest') return response.end(name === broken ? 'kaputt' : files[name])
    response.end(JSON.stringify({ tag_name: 'v1', assets: Object.entries(files).map(([name, text]) => ({ name, url: `http://127.0.0.1:${server.address().port}/${name}`, digest: `sha256:${createHash('sha256').update(text).digest('hex')}` })) }))
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  const pull = () => { asked = []; return promisify(execFile)('sh', [path.join(__dirname, '../update-server/pull.sh').replace(/\\/g, '/')], { cwd: folder, env: { ...process.env, API: `http://127.0.0.1:${server.address().port}/latest`, TARGET: 'srv', SECRET: 'token' } }) }
  const present = () => fs.readdirSync(target).sort()
  try {
    files = { 'a.exe': 'eins' }
    await assert.rejects(pull(), /keine update\.json/)
    files = { 'a.exe': 'eins', 'update.json': '{"version": "1"}' }
    broken = 'a.exe'
    await assert.rejects(pull(), /Beschädigt: a\.exe/)
    assert.deepStrictEqual(present(), [], 'Nach einem Fehler bleibt nichts liegen')
    broken = ''
    await pull()
    assert.deepStrictEqual(present(), ['a.exe', 'update.json'])
    assert.equal(fs.readFileSync(path.join(target, 'a.exe'), 'utf8'), 'eins')
    await pull()
    assert.deepStrictEqual(asked, ['/latest'], 'Eine bekannte Version wird nicht noch einmal geladen')
    files = { 'b.exe': 'zwei', 'update.json': '{"version": "2"}' }
    await pull()
    assert.deepStrictEqual(present(), ['a.exe', 'b.exe', 'update.json'])
  } finally {
    server.close()
    fs.rmSync(folder, { recursive: true, force: true })
  }
})
