import { mockIPC } from '@tauri-apps/api/mocks'

const GB = 1024 ** 3
const guest = (type: string, vmid: number, name: string, node: string, on: boolean, cpu: number, maxcpu: number, mem: number, maxmem: number) =>
  ({ type, vmid, name, node, status: on ? 'running' : 'stopped', cpu: on ? cpu : 0, maxcpu, mem: on ? mem * GB : 0, maxmem: maxmem * GB,
    disk: type === 'lxc' ? 3.2 * GB : 0, maxdisk: 32 * GB, uptime: on ? vmid * 3711 : 0 })

/** Beispieldaten für "npm run dev". Fehler: Passwort "falsch" oder die VM "windows-test" starten. Benutzer "zwei" braucht 2FA. */
export function fake() {
  let account = JSON.parse(localStorage.getItem('dev-account') ?? 'null')
  const data: any[] = [
    { type: 'node', node: 'pve1', status: 'online', cpu: 0.18, maxcpu: 16, mem: 41 * GB, maxmem: 64 * GB, disk: 30 * GB, maxdisk: 94 * GB, uptime: 912345 },
    { type: 'node', node: 'pve2', status: 'offline' },
    guest('lxc', 101, 'proxy', 'pve1', true, 0.02, 2, 0.4, 1), guest('lxc', 103, 'datenbank', 'pve1', true, 0.11, 4, 3.1, 8),
    guest('qemu', 110, 'windows-test', 'pve1', false, 0, 4, 0, 16), guest('qemu', 111, 'ein-sehr-langer-name-fuer-eine-virtuelle-maschine', 'pve1', true, 0.93, 8, 15.2, 16),
    { type: 'storage', node: 'pve1' }, { ...guest('qemu', 900, 'vorlage', 'pve1', false, 0, 2, 0, 2), template: 1 },
  ]
  const now = () => Math.floor(Date.now() / 1000)
  const tasks: any[] = [{ upid: 'a', node: 'pve1', type: 'vzdump', id: '101', user: 'root@pam', starttime: now() - 7200, endtime: now() - 7100, status: 'OK' }]
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
  const keep = (next: any) => { account = next; localStorage.setItem('dev-account', JSON.stringify(next)) }
  const snapshots: any[] = [{ name: 'vor_update', snaptime: now() - 86400, description: 'vor dem Upgrade' }, { name: 'current' }]
  const rrd = Array.from({ length: 60 }, (_, i) => ({ time: i, cpu: 0.2 + 0.15 * Math.sin(i / 5), mem: (3 + Math.sin(i / 9)) * GB, maxmem: 8 * GB, memused: 40 * GB, memtotal: 64 * GB, netin: 20000 + 15000 * Math.sin(i / 3) }))
  const access: Record<string, any[]> = {
    users: [{ userid: 'root@pam', enable: 1, tokens: [{ tokenid: 'monitoring', privsep: 1, comment: 'für Pulse' }] }, { userid: 'marie@pve', enable: 1, groups: 'technik', comment: 'Technik', expire: now() + 9e6 }, { userid: 'alt@pve', enable: 0 }],
    groups: [{ groupid: 'technik', users: 'marie@pve', comment: 'Darf Gäste bedienen' }],
    roles: [{ roleid: 'Administrator', special: 1, privs: 'Datastore.Allocate,Datastore.Audit,Permissions.Modify,Sys.Audit,Sys.Console,User.Modify,VM.Audit,VM.Console,VM.PowerMgmt' }, { roleid: 'NoAccess', special: 1, privs: '' }, { roleid: 'Bediener', privs: 'VM.Audit,VM.PowerMgmt' }],
    acl: [{ path: '/vms', type: 'group', ugid: 'technik', roleid: 'Bediener', propagate: 1 }],
    domains: [{ realm: 'pam', type: 'pam', comment: 'Linux PAM' }, { realm: 'pve', type: 'pve', default: 1 }, { realm: 'firma', type: 'ldap' }],
  }
  const ids: Record<string, string> = { users: 'userid', groups: 'groupid', roles: 'roleid', domains: 'realm' }
  /** Der Rechtebereich: Benutzer "verboten" anlegen zeigt eine fehlende Berechtigung. */
  function accessAnswer(method: string, [, kind, id, sub, token]: string[], q: any) {
    const rows = access[kind]
    if (method === 'GET') return rows
    if (sub === 'token') {
      const user = rows.find((u) => u.userid === id), rest = (user.tokens ?? []).filter((t: any) => t.tokenid !== token)
      user.tokens = method === 'DELETE' ? rest : [...rest, { tokenid: token, ...q }]
      return { value: '12345678-aaaa-bbbb-cccc-1234567890ab' }
    }
    if (!rows || sub) return null
    if (kind === 'acl') {
      const type = ['user', 'group', 'token'].find((t) => q[`${t}s`])!, entry = { path: q.path, type, ugid: q[`${type}s`], roleid: q.roles, propagate: +(q.propagate ?? 1) }
      access.acl = q.delete ? rows.filter((e) => e.path !== entry.path || e.ugid !== entry.ugid) : [...rows, entry]
      return null
    }
    if (String(q.userid).startsWith('verboten')) throw 'Deinem Benutzer fehlt dafür die Berechtigung in Proxmox: /access, User.Modify'
    if (method === 'POST') rows.push(q)
    if (method === 'PUT') Object.assign(rows.find((r) => r[ids[kind]] === id), q)
    if (method === 'DELETE') access[kind] = rows.filter((r) => r[ids[kind]] !== id)
    return null
  }
  function answer({ method, path, params }: any) {
    const q = Object.fromEntries(params), at = path.join('/'), last = path.at(-1)
    if (path[0] === 'access') return accessAnswer(method, path, q)
    if (last === 'network') return [{ iface: 'vmbr1' }, { iface: 'vmbr0' }]
    if (last === 'rrddata') return rrd
    if (last === 'config') return method === 'GET' ? { name: 'windows-test', hostname: 'proxy', cores: 4, memory: 8192, onboot: 1, digest: 'abc', net0: 'virtio=BC:24:11:00:00:01,bridge=vmbr0', scsi0: 'local-lvm:vm-110-disk-0,size=64G' } : null
    if (last === 'snapshot') { if (method === 'POST') snapshots.push({ name: q.snapname, snaptime: now() }); return snapshots }
    if (method === 'DELETE') { snapshots.splice(snapshots.findIndex((s) => s.name === last), 1); return null }
    if (last === 'content') return [{ volid: 'pbs:backup/vzdump-qemu-110.vma.zst', ctime: now() - 3600, size: 8 * GB }]
    if (last === 'storage') return [{ storage: 'local-lvm', type: 'lvmthin', content: 'rootdir,images', active: 1, used: 17 * GB, total: 75 * GB }, { storage: 'local', type: 'dir', content: 'iso,vztmpl', active: 1, used: 9 * GB, total: 94 * GB }, { storage: 'pbs', type: 'pbs', content: 'backup', active: 0 }]
    if (last === 'services') return [{ service: 'pveproxy', name: 'pveproxy', desc: 'PVE API Proxy Server', state: 'running' }, { service: 'corosync', name: 'corosync', desc: 'Cluster Engine', state: 'dead' }]
    if (at.endsWith('syslog') || last === 'log') return Array.from({ length: 40 }, (_, n) => ({ n, t: `Dec 30 12:00:${String(n).padStart(2, '0')} pve1 pvedaemon[1]: Beispielzeile ${n}` }))
    return 'ok'
  }
  mockIPC(async (command, args: any) => {
    await wait(250)
    switch (command) {
      case 'console_open': {
        const enc = new TextEncoder()
        setTimeout(() => (window as any).__TAURI_INTERNALS__.runCallback(args.data.id, { index: 0, message: enc.encode('root@proxy:~# ').buffer }), 300)
        return { ticket: 'x' }
      }
      case 'console_send': console.log('Konsole:', new TextDecoder().decode(new Uint8Array(args.bytes))); return
      case 'console_close': return
      case 'api': return structuredClone(answer(args.request))
      case 'saved': return account
      case 'probe': return args.fingerprint
        ? { state: 'ready', server: `https://${args.address.replace(/^https:\/\//, '')}`, realms: [{ realm: 'pam', comment: 'Linux PAM standard authentication' }, { realm: 'pve', comment: 'Proxmox VE authentication server', default: 1 }] }
        : { state: 'untrusted', fingerprint: Array(32).fill('A7').join(':') }
      case 'login': {
        const c = args.credentials
        if (c.password === 'falsch') throw 'Anmeldung fehlgeschlagen. Prüfe Benutzername, Passwort und Realm.'
        if (c.username === 'zwei' && !c.challenge) return 'aufgabe'
        keep({ server: `https://${c.address.replace(/^https:\/\//, '')}`, user: `${c.username}@${c.realm}`, fingerprint: c.fingerprint, connected: true })
        return null
      }
      case 'logout': if (account) keep({ ...account, connected: false }); return
      case 'overview': return structuredClone({ resources: data, tasks })
      case 'power': {
        const { vmid, action, node } = args.order
        const task: any = { upid: String(Math.random()), node, type: `qm${action}`, id: String(vmid), user: account.user, starttime: now() }
        tasks.unshift(task)
        await wait(1500)
        task.endtime = now()
        task.status = vmid === 110 ? 'start failed: no space left' : 'OK'
        if (vmid === 110) throw 'Proxmox meldet: start failed: no space left'
        data.find((g) => g.vmid === vmid).status = ['shutdown', 'stop'].includes(action) ? 'stopped' : 'running'
        return
      }
      case 'check_update': return { version: '9.9.9', changes: '- Beispiel für ein Update' }
      case 'install_update': await wait(1500); throw 'Das Update ist fehlgeschlagen: Beispiel'
    }
  })
}
