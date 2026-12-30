import { useCallback, useEffect, useState } from 'react'
import { checkUpdate, installUpdate, isAndroid, VERSION, type Update } from './platform'

const HOUR = 3_600_000

/** Sucht beim Start, danach stündlich und wenn die App nach längerer Zeit wieder nach vorn kommt. */
export function useUpdate() {
  const [update, setUpdate] = useState<Update | null>(null)
  const [status, setStatus] = useState('')
  const [later, setLater] = useState('')
  const look = useCallback(async () => {
    setStatus('Sucht nach Updates')
    try {
      const found = await checkUpdate()
      setUpdate(found)
      setStatus(found ? `Version ${found.version} ist verfügbar` : 'Die App ist aktuell')
    } catch (e) { setStatus(String(e)) }
  }, [])
  useEffect(() => {
    let last = Date.now()
    const again = () => { if (!document.hidden && Date.now() - last > HOUR) { last = Date.now(); look() } }
    look()
    const timer = setInterval(again, HOUR / 4)
    document.addEventListener('visibilitychange', again)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', again) }
  }, [look])
  return { update: update?.version === later ? null : update, status, look, setLater }
}

type Props = ReturnType<typeof useUpdate>

export function UpdateCard({ update, setLater }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!update) return null

  async function install() {
    setBusy(true); setError('')
    try { await installUpdate() } catch (e) { setError(String(e)) }
    setBusy(false)
  }
  return (
    <section className="update" aria-label="Update">
      <h2>Version {update.version} ist da</h2>
      <ul>{update.changes.split('\n').map((line) => line.replace(/^- /, '').trim()).filter(Boolean).map((line) => <li key={line}>{line}</li>)}</ul>
      <p className="muted">{isAndroid ? 'Der Browser lädt die neue App. Öffne danach die Datei.' : 'Die App installiert das Update und startet neu.'}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="primary" disabled={busy} onClick={install}>{busy ? 'Wird geladen' : 'Jetzt aktualisieren'}</button>
        <button disabled={busy} onClick={() => setLater(update.version)}>Später</button>
      </div>
    </section>
  )
}

export function UpdateLine({ status, look, setLater }: Props) {
  return <><span role="status">Version {VERSION}. {status}</span><button className="link" onClick={() => { setLater(''); look() }}>Nach Updates suchen</button></>
}
