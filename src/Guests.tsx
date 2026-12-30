import { useCallback, useEffect, useRef, useState } from 'react'
import { power, resources, type Action, type Guest, type Node, type Resource } from './platform'

const PAUSE = 5000
const doing: Record<Action, string> = { start: 'startet', shutdown: 'fährt herunter', reboot: 'startet neu', stop: 'wird gestoppt' }
const states: Record<string, string> = { running: 'läuft', stopped: 'aus', paused: 'pausiert', suspended: 'pausiert', online: 'online', offline: 'offline' }
const isNode = (r: Resource): r is Node => r.type === 'node'
const isGuest = (r: Resource): r is Guest => (r.type === 'qemu' || r.type === 'lxc') && !r.template
const key = (guest: Guest) => `${guest.type}/${guest.vmid}`
const label = (guest: Guest) => guest.name || `${guest.type === 'lxc' ? 'Container' : 'VM'} ${guest.vmid}`
const gb = (bytes = 0) => (bytes / 1024 ** 3).toLocaleString('de-DE', { maximumFractionDigits: 1 })

function Usage({ of }: { of: Guest | Node }) {
  return <span className="usage">CPU {Math.round((of.cpu ?? 0) * 100)} %<br />RAM {gb(of.mem)} von {gb(of.maxmem)} GB</span>
}

export function Guests() {
  const [nodes, setNodes] = useState<Node[]>([])
  const [guests, setGuests] = useState<Guest[]>()
  const [offline, setOffline] = useState('')
  const [busy, setBusy] = useState<Record<string, Action>>({})
  const [failed, setFailed] = useState<Record<string, string>>({})
  const [asking, setAsking] = useState<{ guest: Guest; action: 'shutdown' | 'reboot' }>()

  const load = useCallback(async () => {
    try {
      const all = await resources()
      setNodes(all.filter(isNode).sort((a, b) => a.node.localeCompare(b.node)))
      setGuests(all.filter(isGuest).sort((a, b) => a.vmid - b.vmid))
      setOffline('')
    } catch (e) { setOffline(String(e)) }
  }, [])

  // Im Hintergrund fragt die App nicht nach, das spart am Handy Akku.
  useEffect(() => {
    let timer = 0
    let over = false
    const run = async () => {
      clearTimeout(timer)
      if (!document.hidden) await load()
      if (!over) { clearTimeout(timer); timer = window.setTimeout(run, PAUSE) }
    }
    const back = () => { if (!document.hidden) run() }
    run()
    document.addEventListener('visibilitychange', back)
    return () => { over = true; clearTimeout(timer); document.removeEventListener('visibilitychange', back) }
  }, [load])

  async function act(guest: Guest, action: Action) {
    const id = key(guest)
    setAsking(undefined)
    setBusy((all) => ({ ...all, [id]: action }))
    setFailed(({ [id]: _, ...rest }) => rest)
    try { await power(guest, action) } catch (e) { setFailed((all) => ({ ...all, [id]: String(e) })) }
    await load()
    setBusy(({ [id]: _, ...rest }) => rest)
  }

  if (!guests) return offline ? <p className="error" role="alert">{offline}</p> : <p className="muted">Lädt</p>
  // Ohne Leserecht auf die Knoten fehlen sie in der Antwort, die Gäste nennen ihren Knoten trotzdem.
  const names = [...new Set([...nodes.map((n) => n.node), ...guests.map((g) => g.node)])]
  return (
    <>
      {offline && <p className="error" role="alert">{offline} Die Anzeige ist nicht aktuell.</p>}
      {!guests.length && <p>Keine VMs oder Container sichtbar. Falls es welche gibt, fehlt dem Token die Berechtigung: Gib ihm in Proxmox auf <code>/</code> die Rolle <code>PVEVMUser</code>.</p>}
      {names.map((name) => {
        const node = nodes.find((n) => n.node === name)
        return (
          <section key={name}>
            <h2><span>{name}{node && <small>{states[node.status] ?? node.status}</small>}</span>{node?.maxmem && <Usage of={node} />}</h2>
            <ul>
              {guests.filter((g) => g.node === name).map((guest) => {
                const id = key(guest)
                const on = guest.status === 'running'
                return (
                  <li key={id}>
                    <div className="who">
                      <strong>{label(guest)}</strong>
                      <span className={on ? 'on' : 'muted'}>{busy[id] ? doing[busy[id]] : states[guest.status] ?? guest.status}</span>
                      <span className="muted">{guest.type === 'lxc' ? 'Container' : 'VM'} {guest.vmid}</span>
                    </div>
                    {on && <Usage of={guest} />}
                    <div className="actions">
                      {on ? <>
                        <button disabled={!!busy[id]} aria-label={`${label(guest)} neu starten`} onClick={() => setAsking({ guest, action: 'reboot' })}>Neustart</button>
                        <button disabled={!!busy[id]} aria-label={`${label(guest)} ausschalten`} onClick={() => setAsking({ guest, action: 'shutdown' })}>Ausschalten</button>
                      </> : <button disabled={!!busy[id]} aria-label={`${label(guest)} starten`} onClick={() => act(guest, 'start')}>Starten</button>}
                    </div>
                    {failed[id] && <p className="error" role="alert">{failed[id]}</p>}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      {asking && <Ask {...asking} onAct={(action) => act(asking.guest, action)} onClose={() => setAsking(undefined)} />}
    </>
  )
}

function Ask({ guest, action, onAct, onClose }: { guest: Guest; action: 'shutdown' | 'reboot'; onAct(action: Action): void; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { box.current?.showModal() }, [])
  return (
    <dialog ref={box} onClose={onClose} aria-labelledby="ask">
      <h2 id="ask">{label(guest)} {action === 'reboot' ? 'neu starten' : 'ausschalten'}?</h2>
      {action === 'shutdown' && <p>Sofort stoppen wirkt wie Stecker ziehen. Nicht gespeicherte Daten gehen dabei verloren.</p>}
      <div className="actions">
        {action === 'reboot' ? <button className="primary" onClick={() => onAct('reboot')}>Neu starten</button> : <>
          <button className="primary" onClick={() => onAct('shutdown')}>Herunterfahren</button>
          <button className="danger" onClick={() => onAct('stop')}>Sofort stoppen</button>
        </>}
        <button onClick={() => box.current?.close()}>Abbrechen</button>
      </div>
    </dialog>
  )
}
