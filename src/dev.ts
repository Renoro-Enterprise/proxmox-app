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
  mockIPC(async (command, args: any) => {
    await wait(250)
    switch (command) {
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
      case 'check_update': return { version: '0.3.0', changes: '- SSH-Terminal direkt in der App' }
      case 'install_update': await wait(1500); throw 'Das Update ist fehlgeschlagen: Beispiel'
    }
  })
}
