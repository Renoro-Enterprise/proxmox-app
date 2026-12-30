import { Box, ChevronLeft, CircleCheck, CircleX, LoaderCircle, Monitor, Play, Power, RotateCw, Server, Square, Warehouse } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { overview, power, type Action, type Guest, type Node, type Resource, type Task } from './platform'

const PAUSE = 5000
const states: Record<string, string> = { running: 'läuft', stopped: 'gestoppt', paused: 'pausiert', suspended: 'pausiert', online: 'online', offline: 'offline', unknown: 'unbekannt' }
const taskNames: Record<string, string> = {
  qmstart: 'VM starten', qmshutdown: 'VM herunterfahren', qmreboot: 'VM neu starten', qmstop: 'VM stoppen',
  vzstart: 'CT starten', vzshutdown: 'CT herunterfahren', vzreboot: 'CT neu starten', vzstop: 'CT stoppen',
  vzdump: 'Sicherung', vncproxy: 'Konsole', vncshell: 'Shell', aptupdate: 'Paketliste aktualisieren', startall: 'Alle starten', stopall: 'Alle stoppen',
}
const isNode = (r: Resource): r is Node => r.type === 'node'
const isGuest = (r: Resource): r is Guest => (r.type === 'qemu' || r.type === 'lxc') && !r.template
const id = (guest: Guest) => `${guest.type}/${guest.vmid}`
const short = (guest: Guest) => `${guest.vmid} (${guest.name || (guest.type === 'lxc' ? 'CT' : 'VM')})`
const size = (bytes = 0) => `${(bytes / 1024 ** 3).toLocaleString('de-DE', { maximumFractionDigits: 2 })} GiB`
const percent = (part = 0) => `${(part * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`
const share = (used = 0, max = 0) => (max ? used / max : 0)
const uptime = (s = 0) => (s ? `${s >= 86400 ? `${Math.floor(s / 86400)} T ` : ''}${new Date((s % 86400) * 1000).toISOString().slice(11, 19)}` : '-')
const time = (s: number) => new Date(s * 1000).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })

// Die Auswahl steht in der Adresse, so führt die Zurück-Taste am Handy wieder zum Baum.
const useSelection = () => useSyncExternalStore((change) => { addEventListener('hashchange', change); return () => removeEventListener('hashchange', change) }, () => location.hash.slice(1))

function Icon({ guest }: { guest: Guest }) {
  const Shape = guest.type === 'lxc' ? Box : Monitor
  return <span className={`icon ${guest.status}`}><Shape size={16} aria-hidden /></span>
}

function Meter({ label, used, text }: { label: string; used: number; text: string }) {
  return (
    <div className="meter">
      <div><span>{label}</span><span>{text}</span></div>
      <progress value={used} max={1} aria-label={label} />
    </div>
  )
}

export function Panel({ onExpired }: { onExpired(why: string): void }) {
  const [nodes, setNodes] = useState<Node[]>([])
  const [guests, setGuests] = useState<Guest[]>()
  const [tasks, setTasks] = useState<Task[]>([])
  const [offline, setOffline] = useState('')
  const [busy, setBusy] = useState<Record<string, Action>>({})
  const [failed, setFailed] = useState<Record<string, string>>({})
  const [asking, setAsking] = useState<{ guest: Guest; action: Exclude<Action, 'start'> }>()
  const chosen = useSelection()

  const load = useCallback(async () => {
    try {
      const { resources, tasks } = await overview()
      setNodes(resources.filter(isNode).sort((a, b) => a.node.localeCompare(b.node)))
      setGuests(resources.filter(isGuest).sort((a, b) => a.vmid - b.vmid))
      setTasks([...(tasks ?? [])].sort((a, b) => b.starttime - a.starttime).slice(0, 50))
      setOffline('')
    } catch (e) {
      setOffline(String(e))
      if (String(e).startsWith('Die Sitzung')) onExpired(String(e))
    }
  }, [onExpired])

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
    const key = id(guest)
    setAsking(undefined)
    setBusy((all) => ({ ...all, [key]: action }))
    setFailed(({ [key]: _, ...rest }) => rest)
    try { await power(guest, action) } catch (e) { setFailed((all) => ({ ...all, [key]: String(e) })) }
    await load()
    setBusy(({ [key]: _, ...rest }) => rest)
  }

  if (!guests) return <main className="backdrop">{offline ? <p className="error" role="alert">{offline}</p> : <p>Lädt</p>}</main>
  // Ohne Leserecht auf die Knoten fehlen sie in der Antwort, die Gäste nennen ihren Knoten trotzdem.
  const names = [...new Set([...nodes.map((n) => n.node), ...guests.map((g) => g.node)])]
  const guest = guests.find((g) => id(g) === chosen)
  const node = nodes.find((n) => `node/${n.node}` === chosen)
  const listed = node ? guests.filter((g) => g.node === node.node) : guests
  const open = (key: string) => ({ href: `#${key}`, 'aria-current': chosen === key ? ('page' as const) : undefined })

  return (
    <main className={chosen ? 'panel chosen' : 'panel'}>
      <nav className="tree" aria-label="Ressourcen">
        <h2>Serveransicht</h2>
        <a {...open('datacenter')}><Warehouse size={16} aria-hidden />Datacenter</a>
        {names.map((name) => {
          const of = nodes.find((n) => n.node === name)
          return (
            <ul key={name}>
              <li><a {...open(`node/${name}`)}><span className={`icon ${of?.status ?? ''}`}><Server size={16} aria-hidden /></span>{name}</a>
                <ul>{guests.filter((g) => g.node === name).map((g) => (
                  <li key={id(g)}><a {...open(id(g))}><Icon guest={g} />{short(g)}<span className="hidden">, {states[g.status] ?? g.status}</span></a></li>
                ))}</ul>
              </li>
            </ul>
          )
        })}
      </nav>

      <section className="content" key={chosen}>
        <div className="titlebar">
          <a className="back" href="#" aria-label="Zurück zur Serveransicht"><ChevronLeft size={20} aria-hidden /></a>
          <h1>{guest ? `${guest.type === 'lxc' ? 'Container' : 'Virtuelle Maschine'} ${guest.vmid} (${guest.name ?? ''}) auf Knoten ${guest.node}` : node ? `Knoten ${node.node}` : 'Datacenter'}</h1>
          {guest && <div className="tools">
            <button disabled={!!busy[id(guest)] || guest.status === 'running'} onClick={() => act(guest, 'start')}><Play size={16} aria-hidden />Start</button>
            <button disabled={!!busy[id(guest)] || guest.status !== 'running'} onClick={() => setAsking({ guest, action: 'shutdown' })}><Power size={16} aria-hidden />Herunterfahren</button>
            <button disabled={!!busy[id(guest)] || guest.status !== 'running'} onClick={() => setAsking({ guest, action: 'reboot' })}><RotateCw size={16} aria-hidden />Neustart</button>
            <button disabled={!!busy[id(guest)] || guest.status === 'stopped'} onClick={() => setAsking({ guest, action: 'stop' })}><Square size={16} aria-hidden />Stopp</button>
          </div>}
        </div>
        {offline && <p className="error" role="alert">{offline} Die Anzeige ist nicht aktuell.</p>}
        {guest && failed[id(guest)] && <p className="error" role="alert">{failed[id(guest)]}</p>}

        {guest ? <Summary title="Übersicht" status={busy[id(guest)] ? 'Auftrag läuft' : states[guest.status] ?? guest.status} of={guest} /> : <>
          {node && <Summary title="Übersicht" status={states[node.status] ?? node.status} of={node} />}
          <div className="grid" role="region" aria-label="VMs und Container">
            <table>
              <thead><tr><th>Name</th><th>Status</th><th className="num">CPU</th><th className="num">Arbeitsspeicher</th><th className="num">Laufzeit</th></tr></thead>
              <tbody>{listed.map((g) => (
                <tr key={id(g)} onClick={() => { location.hash = id(g) }}>
                  <td><a href={`#${id(g)}`}><Icon guest={g} />{short(g)}</a></td>
                  <td>{busy[id(g)] ? 'Auftrag läuft' : states[g.status] ?? g.status}</td>
                  <td className="num">{g.status === 'running' ? percent(g.cpu) : '-'}</td>
                  <td className="num">{g.status === 'running' ? percent(share(g.mem, g.maxmem)) : '-'}</td>
                  <td className="num">{uptime(g.uptime)}</td>
                </tr>
              ))}</tbody>
            </table>
            {!listed.length && <p className="hint">Keine VMs oder Container sichtbar. Falls es welche gibt, fehlt deinem Benutzer die Berechtigung dafür.</p>}
          </div>
        </>}
      </section>

      <section className="log" aria-label="Aufgaben">
        <h2>Aufgaben</h2>
        <div>
          <table>
            <thead><tr><th>Startzeit</th><th>Knoten</th><th>Benutzer</th><th>Beschreibung</th><th>Status</th></tr></thead>
            <tbody>{tasks.map((t) => (
              <tr key={t.upid}>
                <td>{time(t.starttime)}</td><td>{t.node}</td><td>{t.user}</td>
                <td>{taskNames[t.type] ?? t.type} {t.id}</td>
                <td className={t.status && t.status !== 'OK' && !t.status.startsWith('WARNINGS') ? 'bad' : ''}>
                  {!t.endtime ? <><LoaderCircle size={14} aria-hidden />läuft</> : t.status === 'OK' ? <><CircleCheck size={14} aria-hidden />OK</> : <><CircleX size={14} aria-hidden />{t.status}</>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      {asking && <Ask {...asking} onAct={() => act(asking.guest, asking.action)} onClose={() => setAsking(undefined)} />}
    </main>
  )
}

function Summary({ title, status, of }: { title: string; status: string; of: Guest | Node }) {
  const on = of.status === 'running' || of.status === 'online'
  return (
    <div className="box">
      <h2>{title}</h2>
      <dl><dt>Status</dt><dd>{status}</dd><dt>Laufzeit</dt><dd>{uptime(of.uptime)}</dd></dl>
      <Meter label="CPU-Last" used={on ? of.cpu ?? 0 : 0} text={`${percent(on ? of.cpu : 0)} von ${of.maxcpu ?? 0} CPU(s)`} />
      <Meter label="Arbeitsspeicher" used={share(of.mem, of.maxmem)} text={`${percent(share(of.mem, of.maxmem))} (${size(of.mem)} von ${size(of.maxmem)})`} />
      <Meter label="Festplatte" used={share(of.disk, of.maxdisk)} text={of.disk ? `${percent(share(of.disk, of.maxdisk))} (${size(of.disk)} von ${size(of.maxdisk)})` : size(of.maxdisk)} />
    </div>
  )
}

const questions = { shutdown: 'herunterfahren', reboot: 'neu starten', stop: 'sofort stoppen' }

function Ask({ guest, action, onAct, onClose }: { guest: Guest; action: keyof typeof questions; onAct(): void; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { box.current?.showModal() }, [])
  return (
    <dialog ref={box} onClose={onClose} aria-labelledby="ask" className="window">
      <h2 id="ask">Bestätigen</h2>
      <div className="body">
        <p>{short(guest)} {questions[action]}?</p>
        {action === 'stop' && <p className="hint">Stopp wirkt wie Stecker ziehen. Nicht gespeicherte Daten gehen dabei verloren.</p>}
      </div>
      <div className="bar">
        <button onClick={() => box.current?.close()}>Nein</button>
        <button className="primary" onClick={onAct}>Ja</button>
      </div>
    </dialog>
  )
}
