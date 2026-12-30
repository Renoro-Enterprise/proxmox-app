import { mockIPC } from '@tauri-apps/api/mocks'

const GB = 1024 ** 3
const guest = (type: string, vmid: number, name: string, node: string, on: boolean, cpu: number, maxcpu: number, mem: number, maxmem: number) =>
  ({ type, vmid, name, node, status: on ? 'running' : 'stopped', cpu: on ? cpu : 0, maxcpu, mem: on ? mem * GB : 0, maxmem: maxmem * GB })

/** Beispieldaten für "npm run dev". Fehler auslösen: Secret "falsch" oder die VM "windows-test" starten. */
export function fake() {
  let server = localStorage.getItem('dev-server')
  const data: any[] = [
    { type: 'node', node: 'pve1', status: 'online', cpu: 0.18, maxcpu: 16, mem: 41 * GB, maxmem: 64 * GB },
    { type: 'node', node: 'pve2', status: 'offline' },
    guest('lxc', 101, 'proxy', 'pve1', true, 0.02, 2, 0.4, 1), guest('lxc', 103, 'datenbank', 'pve1', true, 0.11, 4, 3.1, 8),
    guest('qemu', 110, 'windows-test', 'pve1', false, 0, 4, 0, 16), guest('qemu', 111, 'ein-sehr-langer-name-fuer-eine-virtuelle-maschine', 'pve1', true, 0.93, 8, 15.2, 16),
    { type: 'storage', node: 'pve1' }, { ...guest('qemu', 900, 'vorlage', 'pve1', false, 0, 2, 0, 2), template: 1 },
  ]
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
  mockIPC(async (command, args: any) => {
    await wait(300)
    switch (command) {
      case 'connected': return server
      case 'connect':
        if (args.secret === 'falsch') throw 'Proxmox lehnt das Token ab. Prüfe Token-ID und Secret.'
        if (!args.fingerprint) return { state: 'untrusted', fingerprint: Array(32).fill('A7').join(':') }
        localStorage.setItem('dev-server', server = `https://${args.address}:8006`)
        return { state: 'connected', server }
      case 'disconnect': localStorage.removeItem('dev-server'); server = null; return
      case 'resources': return structuredClone(data)
      case 'power': {
        await wait(1500)
        if (args.order.vmid === 110) throw 'Proxmox meldet: start failed: no space left'
        data.find((g) => g.vmid === args.order.vmid).status = ['shutdown', 'stop'].includes(args.order.action) ? 'stopped' : 'running'
        return
      }
      case 'check_update': return { version: '0.2.0', changes: '- SSH-Terminal direkt in der App\n- Dateien hoch- und herunterladen' }
      case 'install_update': await wait(1500); throw 'Das Update ist fehlgeschlagen: Beispiel'
    }
  })
}
