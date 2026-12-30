import { useState, type FormEvent } from 'react'
import { connect } from './platform'

export function Connect({ onDone }: { onDone(server: string): void }) {
  const [address, setAddress] = useState('')
  const [tokenId, setTokenId] = useState('')
  const [secret, setSecret] = useState('')
  const [print, setPrint] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const outcome = await connect(address, tokenId, secret, print || undefined)
      if (outcome.state === 'connected') return onDone(outcome.server)
      setPrint(outcome.fingerprint)
    } catch (e) { setError(String(e)) }
    setBusy(false)
  }

  if (print) return (
    <form onSubmit={submit}>
      <h1>Ist das dein Server?</h1>
      <p>Proxmox nutzt ein eigenes Zertifikat, das die App noch nicht kennt. Vergleiche den Fingerabdruck mit dem in Proxmox: Knoten auswählen, dann System, Zertifikate, <code>pve-ssl.pem</code>.</p>
      <p className="print">{print}</p>
      <p className="muted">Stimmt er nicht überein, brich ab. Dein Token wurde noch nicht gesendet.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="primary" disabled={busy}>{busy ? 'Verbindet' : 'Stimmt überein, verbinden'}</button>
        <button type="button" disabled={busy} onClick={() => { setPrint(''); setError('') }}>Abbrechen</button>
      </div>
    </form>
  )

  return (
    <form onSubmit={submit}>
      <h1>Server verbinden</h1>
      <label>Adresse<input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.178.10" required autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url" /></label>
      <label>Token-ID<input value={tokenId} onChange={(e) => setTokenId(e.target.value)} placeholder="benutzer@pam!app" required autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
      <label>Secret<input value={secret} onChange={(e) => setSecret(e.target.value)} type="password" required autoComplete="off" /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Verbindet' : 'Verbinden'}</button></div>
      <details>
        <summary>Woher bekomme ich das Token?</summary>
        <ol>
          <li>In Proxmox auf Rechenzentrum, Berechtigungen, API-Token gehen.</li>
          <li>Hinzufügen wählen, Benutzer und einen Namen eintragen, etwa <code>app</code>.</li>
          <li>Das Secret kopieren. Proxmox zeigt es nur einmal.</li>
          <li>Unter Berechtigungen dem Token auf <code>/</code> die Rolle <code>PVEVMUser</code> geben, für die Auslastung der Knoten zusätzlich <code>PVEAuditor</code>.</li>
        </ol>
      </details>
    </form>
  )
}
