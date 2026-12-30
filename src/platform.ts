import { Channel, invoke, isTauri } from '@tauri-apps/api/core'

declare const __APP_VERSION__: string
export const VERSION = __APP_VERSION__
export const isAndroid = /android/i.test(navigator.userAgent)

/** "npm run dev" im Browser hat kein Rust. Dort antworten Beispieldaten, in der fertigen App fehlen sie. */
export async function prepare() {
  if (import.meta.env.DEV && !isTauri()) (await import('./dev')).fake()
}

export type Kind = 'qemu' | 'lxc'
export type Action = 'start' | 'shutdown' | 'reboot' | 'stop'
type Usage = { status: string; node: string; cpu?: number; maxcpu?: number; mem?: number; maxmem?: number; disk?: number; maxdisk?: number; uptime?: number }
export type Guest = Usage & { type: Kind; vmid: number; name?: string; template?: number }
export type Node = Usage & { type: 'node' }
export type Resource = Guest | Node | { type: 'storage' | 'sdn' | 'pool' }
export type Task = { upid: string; node: string; type: string; id?: string; user: string; starttime: number; endtime?: number; status?: string }
export type Realm = { realm: string; comment?: string; default?: number }
export type Probe = { state: 'ready'; server: string; realms: Realm[] } | { state: 'untrusted'; fingerprint: string }
export type Saved = { server: string; user: string; fingerprint: string | null; connected: boolean }
export type Credentials = { address: string; fingerprint?: string; username: string; realm: string; password: string; challenge?: string }
export type Update = { version: string; changes: string }

export const probe = (address: string, fingerprint?: string) => invoke<Probe>('probe', { address, fingerprint })
export const login = (credentials: Credentials) => invoke<string | null>('login', { credentials })
export const saved = () => invoke<Saved | null>('saved')
export const logout = () => invoke<void>('logout')
export const overview = () => invoke<{ resources: Resource[]; tasks: Task[] | null }>('overview')
export const power = (guest: Guest, action: Action) =>
  invoke<void>('power', { order: { node: guest.node, kind: guest.type, vmid: guest.vmid, action } })
export const checkUpdate = () => invoke<Update | null>('check_update')
export const installUpdate = () => invoke<void>('install_update')

/** Ein Aufruf der Proxmox-Schnittstelle. Rust lässt nur nodes, cluster, storage und die Verwaltung unter access durch, keine Tickets. */
export const api = <T = any>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: (string | number)[], params: Record<string, string | number> = {}, wait = false) =>
  invoke<T>('api', { request: { method, path: path.map(String), params: Object.entries(params).map(([k, v]) => [k, String(v)]), wait } })

export type Target = { node: string; kind: Kind | 'node'; vmid?: number }
export type Link = { ticket: string; send(bytes: Uint8Array): void; close(): void }

/** Öffnet die Konsole. Eine leere Nachricht an onData heißt, die Verbindung ist zu Ende. */
export async function openConsole(target: Target, onData: (bytes: Uint8Array) => void): Promise<Link> {
  const data = new Channel<ArrayBuffer>()
  data.onmessage = (buffer) => onData(new Uint8Array(buffer))
  const { ticket } = await invoke<{ ticket: string }>('console_open', { target, data })
  return {
    ticket,
    send: (bytes) => { invoke('console_send', { bytes: Array.from(bytes) }) },
    close: () => { invoke('console_close') },
  }
}
