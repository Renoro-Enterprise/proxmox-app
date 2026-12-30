import { useEffect, useMemo, useRef, useState } from 'react'
import { command, type Script } from './command'
import list from './scripts.json'
import { Card, useData } from './Tabs'

const scripts = list as Script[]
const kinds: Record<string, string> = { ct: 'Container', vm: 'VM', turnkey: 'Container', tools: 'Werkzeug' }
const kind = (s: Script) => kinds[s.path.split('/')[0]]
const counts = new Map<string, number>()
for (const tag of scripts.flatMap((s) => s.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1)
const topics = [...counts].filter(([, count]) => count >= 5).map(([tag]) => tag).sort()

/** Der Katalog von community-scripts.org. Die Scripts brauchen root auf dem Knoten, das hat in der Shell nur root@pam ohne weitere Anmeldung. */
export function Scripts({ node, user, onRun }: { node: string; user: string; onRun(run: string, title: string): void }) {
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [topic, setTopic] = useState('')
  const [chosen, setChosen] = useState<Script>()
  const root = user === 'root@pam'
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const found = useMemo(() => scripts.filter((s) => (!type || kind(s) === type) && (!topic || s.tags.includes(topic))
    && words.every((w) => `${s.name} ${s.path} ${s.tags.join(' ')}`.toLowerCase().includes(w))), [search, type, topic])
  return (
    <Card title="Community-Scripts">
      <p className="note">Apps und Werkzeuge von community-scripts.org, einem freien Projekt, das nicht zu Proxmox gehört.</p>
      {!root && <p className="note error">Zum Ausführen musst du als root@pam angemeldet sein.</p>}
      <div className="inline filter">
        <input type="search" aria-label="Scripts suchen" placeholder="Suchen, etwa Docker" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Art" value={type} onChange={(e) => setType(e.target.value)}><option value="">Alle Arten</option>{[...new Set(Object.values(kinds))].map((k) => <option key={k}>{k}</option>)}</select>
        <select aria-label="Kategorie" value={topic} onChange={(e) => setTopic(e.target.value)}><option value="">Alle Kategorien</option>{topics.map((t) => <option key={t}>{t}</option>)}</select>
      </div>
      <p className="note" role="status">{found.length} Scripts</p>
      <ul className="rows long">{found.map((s) => (
        <li key={s.path}>
          <div><strong>{s.name}</strong><small>{[kind(s), ...s.tags].join(', ')}</small>{s.source && <small>{s.source}</small>}</div>
          <button disabled={!root} onClick={() => setChosen(s)}>{kind(s) === 'Werkzeug' ? 'Ausführen' : 'Installieren'}</button>
        </li>
      ))}</ul>
      {chosen && <Install script={chosen} node={node} onClose={() => setChosen(undefined)} onRun={(run) => { setChosen(undefined); onRun(run, `${chosen.name} auf ${node}`) }} />}
    </Card>
  )
}

function Install({ script, node, onRun, onClose }: { script: Script; node: string; onRun(run: string): void; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [settings, setSettings] = useState<Record<string, string>>({})
  useEffect(() => { box.current?.showModal() }, [])
  const storages = useData<{ storage: string; content: string }[]>(['nodes', node, 'storage'], { enabled: 1 })
  const bridges = useData<{ iface: string }[]>(['nodes', node, 'network'], { type: 'any_bridge' })
  const fit = (content: string) => (storages.data ?? []).filter((s) => s.content.split(',').includes(content)).map((s) => s.storage)
  const run = command(script, settings)
  const select = (key: string, label: string, empty: string, options: string[]) =>
    <label><span>{label}</span><select name={key} defaultValue=""><option value="">{empty}</option>{options.map((o) => <option key={o}>{o}</option>)}</select></label>
  return (
    <dialog ref={box} onClose={onClose} className="window form" aria-labelledby="install">
      <h2 id="install">{script.name}</h2>
      <form onChange={(e) => setSettings(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>)} onSubmit={(e) => { e.preventDefault(); onRun(run) }}>
        <div className="body">
          <p>Das Script läuft als root auf {node} und wird dafür frisch aus dem Internet geladen. Lass die App offen, bis es fertig ist.</p>
          {script.path.startsWith('ct/') ? <>
            <p className="hint">Leere Felder übernimmt das Script mit seinem Standard.</p>
            <label><span>Hostname</span><input name="var_hostname" pattern="[A-Za-z0-9]([A-Za-z0-9.\-]*[A-Za-z0-9])?" title="Buchstaben, Ziffern, Punkt und -" autoCapitalize="none" autoComplete="off" /></label>
            <label><span>CPU-Kerne</span><input name="var_cpu" type="number" min={1} /></label>
            <label><span>Speicher (MiB)</span><input name="var_ram" type="number" min={128} /></label>
            <label><span>Festplatte (GB)</span><input name="var_disk" type="number" min={1} /></label>
            {select('var_container_storage', 'Speicherort', 'Das Script fragt', fit('rootdir'))}
            {select('var_template_storage', 'Ort für Vorlagen', 'Das Script fragt', fit('vztmpl'))}
            {select('var_brg', 'Netzwerk', 'Standard (vmbr0)', (bridges.data ?? []).map((b) => b.iface).sort())}
            <label><span>IP-Adresse</span><input name="var_net" placeholder="Leer: DHCP" pattern="\d{1,3}(\.\d{1,3}){3}\/\d{1,2}" title="Mit Netzgröße, etwa 192.168.1.50/24" /></label>
            <label><span>Gateway</span><input name="var_gateway" required={!!settings.var_net} disabled={!settings.var_net} pattern="\d{1,3}(\.\d{1,3}){3}" title="Etwa 192.168.1.1" /></label>
          </> : <p>Das Script fragt im Terminal nach allem, was es wissen muss.</p>}
          <p className="hint">Dieser Befehl wird ausgeführt:</p>
          <p className="print">{run}</p>
        </div>
        <div className="bar">
          <button type="button" onClick={() => box.current?.close()}>Abbrechen</button>
          <button className="primary">Ausführen</button>
        </div>
      </form>
    </dialog>
  )
}
