import { useState, type FormEvent, type ReactNode } from 'react'
import { login, probe, type Realm, type Saved } from './platform'

type Step =
  | { at: 'server' }
  | { at: 'trust'; fingerprint: string }
  | { at: 'login'; server: string; realms: Realm[] }
  | { at: 'tfa'; server: string; realms: Realm[]; challenge: string }

/** Mit Port, so wie er beim nächsten Verbinden wieder gebraucht wird. */
const hostOf = (server: string) => server.replace('https://', '')

const plain = { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false } as const

export function Login({ last, notice, onDone }: { last: Saved | null; notice: string; onDone(): void }) {
  const [step, setStep] = useState<Step>({ at: 'server' })
  const [address, setAddress] = useState(last ? hostOf(last.server) : '')
  const [print, setPrint] = useState(last?.fingerprint ?? undefined)
  const [username, setUsername] = useState(last?.user.split('@')[0] ?? '')
  const [realm, setRealm] = useState(last?.user.split('@')[1] ?? '')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(notice)

  async function run(work: () => Promise<void>) {
    setBusy(true); setError('')
    try { await work() } catch (e) { setError(String(e)) }
    setBusy(false)
  }

  async function connect(fingerprint?: string) {
    // Ein gemerkter Fingerabdruck gilt nur für die Adresse, zu der er gehört.
    const answer = await probe(address, fingerprint)
    if (answer.state === 'untrusted') { setPrint(undefined); return setStep({ at: 'trust', fingerprint: answer.fingerprint }) }
    const realms = answer.realms
    setRealm((now) => (realms.some((r) => r.realm === now) ? now : (realms.find((r) => r.default) ?? realms[0])?.realm ?? ''))
    setPrint(fingerprint)
    setStep({ at: 'login', server: answer.server, realms })
  }

  async function signIn() {
    if (step.at !== 'login' && step.at !== 'tfa') return
    const credentials = { address: step.server, fingerprint: print, username, realm }
    const challenge = await login(step.at === 'tfa' ? { ...credentials, password: code, challenge: step.challenge } : { ...credentials, password })
    if (!challenge) return onDone()
    setStep({ at: 'tfa', server: step.server, realms: step.realms, challenge })
  }

  const back = () => { setStep({ at: 'server' }); setError(''); setPassword(''); setCode('') }
  const submit = (work: () => Promise<void>) => (event: FormEvent) => { event.preventDefault(); run(work) }
  const host = step.at === 'login' || step.at === 'tfa' ? new URL(step.server).host : address

  if (step.at === 'server') return (
    <Window title="Mit Server verbinden" error={error} onSubmit={submit(() => connect(last && hostOf(last.server) === address.trim() ? print : undefined))}
      buttons={<button className="primary" disabled={busy}>{busy ? 'Verbindet' : 'Weiter'}</button>}>
      <label><span>Server</span><input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.178.10" required inputMode="url" {...plain} /></label>
      <p className="hint">Adresse oder Name deines Proxmox. Ohne Portangabe gilt 8006. Über das Internet hinter einem Proxy meist :443.</p>
    </Window>
  )

  if (step.at === 'trust') return (
    <Window title="Unbekanntes Zertifikat" error={error} onSubmit={submit(() => connect(step.fingerprint))}
      buttons={<><button type="button" disabled={busy} onClick={back}>Abbrechen</button><button className="primary" disabled={busy}>Stimmt überein</button></>}>
      <p>Vergleiche den Fingerabdruck mit dem in Proxmox unter Knoten, System, Zertifikate, <code>pve-ssl.pem</code>.</p>
      <p className="print">{step.fingerprint}</p>
      <p className="hint">Stimmt er nicht überein, brich ab. Dein Passwort wurde noch nicht gesendet.</p>
    </Window>
  )

  return (
    <Window title={`Proxmox VE Anmeldung: ${host}`} error={error} onSubmit={submit(signIn)}
      buttons={<><button type="button" disabled={busy} onClick={back}>Zurück</button><button className="primary" disabled={busy}>{busy ? 'Prüft' : 'Anmelden'}</button></>}>
      {step.at === 'tfa' ? <>
        <p>Gib den Code aus deiner Authenticator-App ein.</p>
        <label><span>Code</span><input key="code" value={code} onChange={(e) => setCode(e.target.value)} required inputMode="numeric" autoComplete="one-time-code" autoFocus /></label>
      </> : <>
        <label><span>Benutzername</span><input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="root" required autoComplete="username" {...plain} /></label>
        <label><span>Passwort</span><input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required autoComplete="current-password" /></label>
        <label><span>Realm</span><select value={realm} onChange={(e) => setRealm(e.target.value)}>
          {step.realms.map((r) => <option key={r.realm} value={r.realm}>{r.comment ?? r.realm}</option>)}
        </select></label>
      </>}
    </Window>
  )
}

function Window({ title, error, buttons, children, onSubmit }: { title: string; error: string; buttons: ReactNode; children: ReactNode; onSubmit(e: FormEvent): void }) {
  return (
    <main className="backdrop">
      <form className="window" onSubmit={onSubmit}>
        <h1>{title}</h1>
        <div className="body">{children}{error && <p className="error" role="alert">{error}</p>}</div>
        <div className="bar">{buttons}</div>
      </form>
    </main>
  )
}
