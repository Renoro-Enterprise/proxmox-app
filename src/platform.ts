import { invoke, isTauri } from '@tauri-apps/api/core'

declare const __APP_VERSION__: string
export const VERSION = __APP_VERSION__
export const isAndroid = /android/i.test(navigator.userAgent)

/** "npm run dev" im Browser hat kein Rust. Dort antworten Beispieldaten, in der fertigen App fehlen sie. */
export async function prepare() {
  if (import.meta.env.DEV && !isTauri()) (await import('./dev')).fake()
}

export type Kind = 'qemu' | 'lxc'
export type Action = 'start' | 'shutdown' | 'reboot' | 'stop'
type Usage = { status: string; node: string; cpu?: number; maxcpu?: number; mem?: number; maxmem?: number }
export type Guest = Usage & { type: Kind; vmid: number; name?: string; template?: number }
export type Node = Usage & { type: 'node' }
export type Resource = Guest | Node | { type: 'storage' | 'sdn' | 'pool' }
export type Outcome = { state: 'connected'; server: string } | { state: 'untrusted'; fingerprint: string }
export type Update = { version: string; changes: string }

export const connected = () => invoke<string | null>('connected')
export const connect = (address: string, tokenId: string, secret: string, fingerprint?: string) =>
  invoke<Outcome>('connect', { address, tokenId, secret, fingerprint })
export const disconnect = () => invoke<void>('disconnect')
export const resources = () => invoke<Resource[]>('resources')
export const power = (guest: Guest, action: Action) =>
  invoke<void>('power', { order: { node: guest.node, kind: guest.type, vmid: guest.vmid, action } })
export const checkUpdate = () => invoke<Update | null>('check_update')
export const installUpdate = () => invoke<void>('install_update')
