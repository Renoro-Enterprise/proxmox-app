import { useEffect, useState } from 'react'
import { Connect } from './Connect'
import { Guests } from './Guests'
import { connected, disconnect } from './platform'
import { UpdateCard, UpdateLine, useUpdate } from './Updates'

export function App() {
  // undefined: noch nicht geladen, null: kein Server verbunden
  const [server, setServer] = useState<string | null>()
  const [error, setError] = useState('')
  const update = useUpdate()
  useEffect(() => { connected().then(setServer, () => setServer(null)) }, [])

  async function leave() {
    if (!confirm('Verbindung trennen? Die App löscht dann Adresse und Token auf diesem Gerät.')) return
    try { await disconnect(); setServer(null); setError('') } catch (e) { setError(String(e)) }
  }

  return (
    <>
      <header>
        <strong>{server ? new URL(server).host : 'Proxmox App'}</strong>
        {server && <button onClick={leave}>Trennen</button>}
      </header>
      <main>
        <UpdateCard {...update} />
        {error && <p className="error" role="alert">{error}</p>}
        {server === null && <Connect onDone={setServer} />}
        {server && <Guests />}
      </main>
      <footer><UpdateLine {...update} /></footer>
    </>
  )
}
