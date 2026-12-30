import { useCallback, useEffect, useState } from 'react'
import { Login } from './Login'
import { logout, saved, type Saved } from './platform'
import { Panel } from './Panel'
import { UpdateCard, UpdateLine, useUpdate } from './Updates'

export function App() {
  // undefined: noch nicht geladen, null: noch nie angemeldet
  const [account, setAccount] = useState<Saved | null>()
  const [notice, setNotice] = useState('')
  const update = useUpdate()
  const reload = useCallback((why = '') => saved().then((a) => { setNotice(why); setAccount(a) }, () => setAccount(null)), [])
  useEffect(() => { reload() }, [reload])

  async function leave() {
    try { await logout(); history.replaceState(null, '', '#'); await reload() } catch (e) { setNotice(String(e)) }
  }

  return (
    <>
      <header className="top">
        <img src="/icon.svg" alt="" width="24" height="24" />
        <strong>Proxmox App</strong>
        {account?.connected && <>
          <span className="who">{account.user} an {new URL(account.server).host}</span>
          <button onClick={leave}>Abmelden</button>
        </>}
      </header>
      <UpdateCard {...update} />
      {account?.connected ? <Panel user={account.user} onExpired={reload} /> : account !== undefined && <Login last={account} notice={notice} onDone={() => reload()} />}
      <footer><UpdateLine {...update} /></footer>
    </>
  )
}
