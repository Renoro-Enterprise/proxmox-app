const assert = require('node:assert')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const { wanted, describe } = require('./scripts.cjs')

const source = fs.readFileSync(path.join(__dirname, '../src/command.ts'), 'utf8')
const loaded = { exports: {} }
new Function('module', 'exports', ts.transpileModule(source, { compilerOptions: { module: 'commonjs' } }).outputText)(loaded, loaded.exports)
const { command } = loaded.exports

test('Nur Scripts für Proxmox-Knoten kommen in den Katalog', () => {
  for (const file of ['ct/docker.sh', 'vm/haos-vm.sh', 'tools/pve/post-pve-install.sh', 'tools/addon/add-tailscale-lxc.sh']) assert(wanted(file), file)
  for (const file of ['ct/headers/docker', 'install/docker-install.sh', 'tools/pve/pbs4-upgrade.sh', 'tools/pve/post-pbs-install.sh', 'tools/addon/netdata.sh', 'ct/a b.sh', 'ct/$(id).sh']) assert(!wanted(file), file)
})

test('Name, Schlagworte und Quelle stehen im Script', () => {
  assert.deepStrictEqual(describe('ct/x.sh', '# Source: https://x.de/ | Github: https://github.com/x\nAPP="X y"\nvar_tags="${var_tags:-a;b}"\n'), { path: 'ct/x.sh', name: 'X y', tags: ['a', 'b'], source: 'https://x.de/' })
  assert.deepStrictEqual(describe('tools/pve/kernel-clean.sh', ''), { path: 'tools/pve/kernel-clean.sh', name: 'Kernel clean', tags: [], source: undefined })
})

test('Einstellungen können nichts in den Befehl einschleusen', () => {
  const script = { path: 'ct/docker.sh', name: 'Docker', tags: [] }
  const run = 'bash -c "$(curl -fsSL https://raw.githubusercontent.com/community-scripts/ProxmoxVE/main/ct/docker.sh)"'
  assert.equal(command(script, { var_cpu: '2', var_ram: ' ' }), `mode=generated var_cpu='2' ${run}`)
  assert.equal(command({ ...script, path: 'vm/a.sh' }, { var_cpu: '2' }), run.replace('ct/docker', 'vm/a'))
  if (spawnSync('bash', ['-c', 'exit 0']).status !== 0) return
  const evil = `a'; echo "$(id)" \`id\` #`
  const typed = command(script, { var_hostname: evil }).replace(run, `sh -c 'printf %s "$var_hostname"'`)
  assert.equal(execFileSync('bash', ['-c', typed], { encoding: 'utf8' }), evil)
})
