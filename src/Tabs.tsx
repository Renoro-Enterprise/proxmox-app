import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api, type Guest, type Node } from './platform'

const size = (bytes = 0) => `${(bytes / 1024 ** 3).toLocaleString('de-DE', { maximumFractionDigits: 2 })} GiB`
export const date = (seconds?: number) => (seconds ? new Date(seconds * 1000).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '-')
const path = (g: Guest) => ['nodes', g.node, g.type, g.vmid]

/** Lädt beim Öffnen und auf Wunsch neu. */
export function useData<T>(key: (string | number)[], params: Record<string, string | number> = {}) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const id = JSON.stringify([key, params])
  const load = useCallback(async () => {
    const [p, q] = JSON.parse(id)
    try { setData(await api<T>('GET', p, q)); setError('') } catch (e) { setError(String(e)) }
  }, [id])
  useEffect(() => { load() }, [load])
  return { data, error, load }
}

/** Führt einen Auftrag aus, zeigt dabei den Stand und lädt danach neu. */
export function useAction(after: () => unknown) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean }>()
  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true); setMessage(undefined)
    try { await work(); setMessage({ text: done, bad: false }) } catch (e) { setMessage({ text: String(e), bad: true }) }
    await after()
    setBusy(false)
  }
  const note = busy ? <p className="note">Auftrag läuft</p> : message && <p className={message.bad ? 'note error' : 'note'} role={message.bad ? 'alert' : 'status'}>{message.text}</p>
  return { busy, run, note }
}

export function Card({ title, tools, error, children }: { title: string; tools?: ReactNode; error?: string; children?: ReactNode }) {
  return (
    <div className="card">
      <div className="head"><h2>{title}</h2>{tools}</div>
      {error && <p className="note error" role="alert">{error}</p>}
      {children}
    </div>
  )
}

function Graph({ label, values, max, text }: { label: string; values: number[]; max: number; text: string }) {
  const points = values.map((v, i) => `${(i / Math.max(values.length - 1, 1)) * 100},${40 - Math.min(v / (max || 1), 1) * 38}`).join(' ')
  return (
    <figure>
      <figcaption><span>{label}</span><span>{text}</span></figcaption>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={`${label}, Verlauf, zuletzt ${text}`}>
        <polygon points={`0,40 ${points} 100,40`} />
        <polyline points={points} />
      </svg>
    </figure>
  )
}

const frames = { hour: 'Stunde', day: 'Tag', week: 'Woche' }

export function Graphs({ of }: { of: Guest | Node }) {
  const [timeframe, setTimeframe] = useState<keyof typeof frames>('hour')
  const node = of.type === 'node'
  const { data, error } = useData<any[]>([...(node ? ['nodes', of.node] : path(of)), 'rrddata'], { timeframe, cf: 'AVERAGE' })
  const rows = (data ?? []).filter((r) => r.cpu !== undefined)
  const last = rows.at(-1) ?? {}
  const memory = (r: any) => (node ? r.memused : r.mem) ?? 0
  const total = (node ? last.memtotal : last.maxmem) ?? 0
  return (
    <Card title="Verlauf" error={error} tools={<select aria-label="Zeitraum" value={timeframe} onChange={(e) => setTimeframe(e.target.value as keyof typeof frames)}>
      {Object.entries(frames).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}>
      {!rows.length ? <p className="note">{data ? 'Keine Messwerte' : 'Lädt'}</p> : <>
        <Graph label="CPU" values={rows.map((r) => r.cpu)} max={1} text={`${Math.round(last.cpu * 100)} %`} />
        <Graph label="Arbeitsspeicher" values={rows.map(memory)} max={total} text={size(memory(last))} />
        <Graph label="Netzwerk eingehend" values={rows.map((r) => r.netin ?? 0)} max={Math.max(...rows.map((r) => r.netin ?? 0))} text={`${Math.round((last.netin ?? 0) / 1024)} KiB/s`} />
      </>}
    </Card>
  )
}

export function Config({ guest }: { guest: Guest }) {
  const { data, error, load } = useData<Record<string, any>>([...path(guest), 'config'])
  const { busy, run, note } = useAction(load)
  const [edit, setEdit] = useState<Record<string, string>>()
  const nameKey = guest.type === 'lxc' ? 'hostname' : 'name'
  // Fehlende Werte bleiben leer. Gesendet wird nur, was sich ändert.
  const before = (key: string) => String(data?.[key] ?? (key === 'onboot' ? 0 : ''))
  const open = () => setEdit(Object.fromEntries([nameKey, 'cores', 'memory', 'description', 'onboot'].map((key) => [key, before(key)])))
  const set = (key: string, value: string) => setEdit((now) => ({ ...now!, [key]: value }))

  function save(event: FormEvent) {
    event.preventDefault()
    const changed = Object.entries(edit!).filter(([key, value]) => value !== before(key))
    setEdit(undefined)
    if (!changed.length) return
    // digest verhindert, dass eine inzwischen geänderte Konfiguration überschrieben wird.
    run(() => api('PUT', [...path(guest), 'config'], { ...Object.fromEntries(changed), ...(data?.digest && { digest: data.digest }) }, true), 'Gespeichert. Manches gilt erst nach einem Neustart.')
  }

  return (
    <Card title="Konfiguration" error={error} tools={!edit && <button disabled={!data || busy} onClick={open}>Bearbeiten</button>}>
      {note}
      {edit ? <form className="fields" onSubmit={save}>
        <label><span>{guest.type === 'lxc' ? 'Hostname' : 'Name'}</span><input value={edit[nameKey]} onChange={(e) => set(nameKey, e.target.value)} /></label>
        <label><span>CPU-Kerne</span><input type="number" min={1} value={edit.cores} onChange={(e) => set('cores', e.target.value)} /></label>
        <label><span>Speicher (MiB)</span><input type="number" min={16} value={edit.memory} onChange={(e) => set('memory', e.target.value)} /></label>
        <label><span>Beim Booten starten</span><select value={edit.onboot} onChange={(e) => set('onboot', e.target.value)}><option value="1">Ja</option><option value="0">Nein</option></select></label>
        <label><span>Notizen</span><textarea rows={4} value={edit.description} onChange={(e) => set('description', e.target.value)} /></label>
        <div className="actions"><button type="button" onClick={() => setEdit(undefined)}>Abbrechen</button><button className="primary">Speichern</button></div>
      </form> : <dl>{Object.entries(data ?? {}).filter(([k]) => k !== 'digest').sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl>}
    </Card>
  )
}

export function Snapshots({ guest }: { guest: Guest }) {
  const { data, error, load } = useData<any[]>([...path(guest), 'snapshot'])
  const { busy, run, note } = useAction(load)
  const [name, setName] = useState('')
  const list = (data ?? []).filter((s) => s.name !== 'current').sort((a, b) => b.snaptime - a.snaptime)

  function create(event: FormEvent) {
    event.preventDefault()
    run(() => api('POST', [...path(guest), 'snapshot'], { snapname: name }, true).then(() => setName('')), `Snapshot ${name} erstellt`)
  }

  return (
    <Card title="Snapshots" error={error}>
      <form className="inline" onSubmit={create}>
        <input aria-label="Name des neuen Snapshots" placeholder="Name, etwa vor_update" value={name} onChange={(e) => setName(e.target.value)} required pattern="[A-Za-z][A-Za-z0-9_\-]+" title="Buchstaben, Ziffern, _ und -, am Anfang ein Buchstabe" autoCapitalize="none" />
        <button className="primary" disabled={busy}>Erstellen</button>
      </form>
      {note}
      <ul className="rows">{list.map((s) => (
        <li key={s.name}>
          <div><strong>{s.name}</strong><small>{date(s.snaptime)}{s.description ? `, ${s.description}` : ''}</small></div>
          <button disabled={busy} onClick={() => confirm(`Auf Snapshot ${s.name} zurücksetzen? Alles seit ${date(s.snaptime)} geht verloren.`) && run(() => api('POST', [...path(guest), 'snapshot', s.name, 'rollback'], {}, true), `Auf ${s.name} zurückgesetzt`)}>Zurücksetzen</button>
          <button className="danger" disabled={busy} onClick={() => confirm(`Snapshot ${s.name} löschen?`) && run(() => api('DELETE', [...path(guest), 'snapshot', s.name], {}, true), `Snapshot ${s.name} gelöscht`)}>Löschen</button>
        </li>
      ))}</ul>
      {data && !list.length && <p className="note">Noch keine Snapshots</p>}
    </Card>
  )
}

export function Backups({ guest }: { guest: Guest }) {
  const storages = useData<any[]>(['nodes', guest.node, 'storage'], { content: 'backup' })
  const [chosen, setChosen] = useState('')
  const storage = chosen || storages.data?.[0]?.storage
  return (
    <Card title="Sicherungen" error={storages.error} tools={storages.data && storages.data.length > 1 && <select aria-label="Speicher" value={storage} onChange={(e) => setChosen(e.target.value)}>{storages.data.map((s) => <option key={s.storage}>{s.storage}</option>)}</select>}>
      {storage ? <BackupList key={storage} guest={guest} storage={storage} /> : <p className="note">{storages.data ? 'Kein Speicher für Sicherungen eingerichtet' : 'Lädt'}</p>}
    </Card>
  )
}

function BackupList({ guest, storage }: { guest: Guest; storage: string }) {
  const { data, error, load } = useData<any[]>(['nodes', guest.node, 'storage', storage, 'content'], { content: 'backup', vmid: guest.vmid })
  const { busy, run, note } = useAction(load)
  // Eine Sicherung kann lange dauern, deshalb wartet die App nicht darauf. Der Stand steht unter Aufgaben.
  const start = () => run(() => api('POST', ['nodes', guest.node, 'vzdump'], { vmid: guest.vmid, storage, mode: 'snapshot', compress: 'zstd' }), 'Sicherung gestartet. Den Stand siehst du unter Aufgaben.')
  return (
    <>
      <div className="inline"><span>{storage}</span><button className="primary" disabled={busy} onClick={start}>Jetzt sichern</button></div>
      {error && <p className="note error" role="alert">{error}</p>}
      {note}
      <ul className="rows">{[...(data ?? [])].sort((a, b) => b.ctime - a.ctime).map((b) => <li key={b.volid}><div><strong>{date(b.ctime)}</strong><small>{size(b.size)}, {b.volid.split('/').pop()}</small></div></li>)}</ul>
      {data && !data.length && <p className="note">Noch keine Sicherungen</p>}
    </>
  )
}

export function Services({ node }: { node: string }) {
  const { data, error, load } = useData<any[]>(['nodes', node, 'services'])
  const { busy, run, note } = useAction(load)
  return (
    <Card title="Dienste" error={error}>
      {note}
      <ul className="rows">{(data ?? []).map((s) => (
        <li key={s.service}>
          <div><strong>{s.name}</strong><small className={s.state === 'running' ? 'good' : ''}>{s.state === 'running' ? 'läuft' : s.state}, {s.desc}</small></div>
          <button disabled={busy} onClick={() => confirm(`Dienst ${s.name} neu starten?`) && run(() => api('POST', ['nodes', node, 'services', s.service, 'restart'], {}, true), `${s.name} neu gestartet`)}>Neu starten</button>
        </li>
      ))}</ul>
    </Card>
  )
}

export function Storage({ node }: { node: string }) {
  const { data, error } = useData<any[]>(['nodes', node, 'storage'])
  return (
    <Card title="Speicher" error={error}>
      <ul className="rows">{(data ?? []).map((s) => (
        <li key={s.storage}>
          <div><strong>{s.storage}</strong><small>{s.type}, {s.active ? `${size(s.used)} von ${size(s.total)} belegt` : 'nicht aktiv'}</small><progress value={s.used ?? 0} max={s.total || 1} aria-label={`Belegung ${s.storage}`} /></div>
        </li>
      ))}</ul>
    </Card>
  )
}

export function Syslog({ node }: { node: string }) {
  // Ohne start liefert Proxmox den Anfang des Protokolls, deshalb ab heute.
  const since = new Date().toLocaleDateString('sv-SE')
  const { data, error, load } = useData<{ n: number; t: string }[]>(['nodes', node, 'syslog'], { since, limit: 1000 })
  const box = useRef<HTMLPreElement>(null)
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight }, [data])
  return (
    <Card title="Systemprotokoll von heute" error={error} tools={<button onClick={load}>Neu laden</button>}>
      <pre ref={box}>{data ? data.map((l) => l.t).join('\n') || 'Keine Einträge' : 'Lädt'}</pre>
    </Card>
  )
}

export function TaskLog({ task, onClose }: { task: { upid: string; node: string; title: string }; onClose(): void }) {
  const { data, error, load } = useData<{ n: number; t: string }[]>(['nodes', task.node, 'tasks', task.upid, 'log'], { limit: 1000 })
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { box.current?.showModal() }, [])
  return (
    <dialog ref={box} onClose={onClose} className="window wide" aria-labelledby="tasklog">
      <h2 id="tasklog">{task.title}</h2>
      <div className="body">{error ? <p className="error">{error}</p> : <pre>{data?.map((l) => l.t).join('\n') ?? 'Lädt'}</pre>}</div>
      <div className="bar"><button onClick={load}>Neu laden</button><button className="primary" onClick={() => box.current?.close()}>Schließen</button></div>
    </dialog>
  )
}
