import { useState } from 'react'
import { api } from './platform'
import { Form, Remove, type Field } from './Form'
import { Card, date, useAction, useData } from './Tabs'

type User = { userid: string; enable?: number; expire?: number; firstname?: string; lastname?: string; email?: string; comment?: string; groups?: string; tokens?: Token[] }
type Token = { tokenid: string; privsep?: number; expire?: number; comment?: string }
type Group = { groupid: string; comment?: string; users?: string }
type Role = { roleid: string; privs?: string; special?: number }
type Entry = { path: string; type: 'user' | 'group' | 'token'; ugid: string; roleid: string; propagate?: number }
type Realm = { realm: string; type: string; comment?: string; default?: number }

/** Was gerade offen ist: anlegen, bearbeiten oder löschen. */
type Open<T> = { mode: string; of?: T }

const day = (seconds?: number) => (seconds ? new Date(seconds * 1000).toLocaleDateString('sv-SE') : '')
/** Das Ablaufdatum gilt ab Mitternacht, leer heißt nie. */
const expiring = ({ expire, ...rest }: Record<string, string>) => ({ ...rest, ...(expire !== undefined && { expire: expire ? new Date(`${expire}T00:00`).getTime() / 1000 : 0 }) })
const until = (seconds?: number) => (seconds ? `, gültig bis ${date(seconds)}` : '')
const comment = (value?: string): Field => ({ key: 'comment', label: 'Kommentar', value })
const byName = <T,>(list: T[] | undefined, name: (item: T) => string) => [...(list ?? [])].sort((a, b) => name(a).localeCompare(name(b)))

export function Users() {
  const { data, error, load } = useData<User[]>(['access', 'users'], { full: 1 })
  const groups = useData<Group[]>(['access', 'groups'])
  const realms = useData<Realm[]>(['access', 'domains'])
  const [open, setOpen] = useState<Open<User>>()
  const close = () => setOpen(undefined)
  const of = open?.of
  // Gruppen, die der Angemeldete nicht sehen darf, stehen nur beim Benutzer. Ohne sie verlöre er sie beim Speichern.
  const member = of?.groups?.split(',').filter(Boolean) ?? []
  const all = byName([...new Set([...(groups.data ?? []).map((g) => g.groupid), ...member])], (g) => g)
  const details: Field[] = [
    { key: 'groups', label: 'Gruppen', type: 'multi', always: !!of, value: all.filter((g) => member.includes(g)).join(','), options: all.map((g) => [g, g]) },
    { key: 'enable', label: 'Aktiv', type: 'check', value: String(of?.enable ?? 1) },
    { key: 'expire', label: 'Läuft ab am', type: 'date', value: day(of?.expire), hint: 'Leer: nie' },
    { key: 'firstname', label: 'Vorname', value: of?.firstname }, { key: 'lastname', label: 'Nachname', value: of?.lastname },
    { key: 'email', label: 'E-Mail', type: 'email', value: of?.email }, comment(of?.comment),
  ]
  return (
    <Card title="Benutzer" error={error} tools={<button className="primary" disabled={!realms.data} onClick={() => setOpen({ mode: 'new' })}>Hinzufügen</button>}>
      <ul className="rows">{byName(data, (u) => u.userid).map((u) => (
        <li key={u.userid}>
          <div><strong>{u.userid}</strong><small>{u.enable === 0 ? 'gesperrt' : 'aktiv'}{until(u.expire)}{u.groups && `, Gruppen: ${u.groups}`}{u.comment && `, ${u.comment}`}</small></div>
          <button onClick={() => setOpen({ mode: 'edit', of: u })}>Bearbeiten</button>
          {/@(pam|pve)$/.test(u.userid) && <button onClick={() => setOpen({ mode: 'password', of: u })}>Passwort</button>}
          {u.userid !== 'root@pam' && <button className="danger" onClick={() => setOpen({ mode: 'delete', of: u })}>Löschen</button>}
        </li>
      ))}</ul>
      {!data && !error && <p className="note">Lädt</p>}
      {open?.mode === 'new' && <Form title="Benutzer hinzufügen" action="Hinzufügen" onClose={close}
        note="Im Realm pam muss es den Linux-Benutzer auf dem Knoten schon geben. Rechte vergibst du danach unter Berechtigungen."
        fields={[
          { key: 'name', label: 'Benutzername', required: true, pattern: '[^\\s:\\/@]+' },
          { key: 'realm', label: 'Realm', type: 'select', options: byName(realms.data, (r) => (r.realm === 'pve' ? '' : r.realm)).map((r) => [r.realm, r.realm]) },
          { key: 'password', label: 'Passwort', type: 'password', min: 8, hint: 'Nur für pve und pam, mindestens 8 Zeichen' },
          ...details,
        ]}
        onSave={async ({ name, realm, ...rest }) => { await api('POST', ['access', 'users'], { userid: `${name}@${realm}`, ...expiring(rest) }); await load() }} />}
      {open?.mode === 'edit' && <Form title={`${of!.userid} bearbeiten`} fields={details} onClose={close}
        onSave={async (values) => { await api('PUT', ['access', 'users', of!.userid], expiring(values)); await load() }} />}
      {open?.mode === 'password' && <Form title={`Passwort von ${of!.userid}`} onClose={close}
        fields={[
          { key: 'password', label: 'Neues Passwort', type: 'password', required: true, min: 8 }, { key: 'again', label: 'Wiederholen', type: 'password', required: true },
          { key: 'confirmation-password', label: 'Dein eigenes aktuelles Passwort', type: 'password', hint: 'Nicht nötig, wenn du als root@pam angemeldet bist' },
        ]}
        onSave={async ({ again, ...rest }) => { if (again !== rest.password) throw 'Die Passwörter stimmen nicht überein.'; await api('PUT', ['access', 'password'], { userid: of!.userid, ...rest }) }} />}
      {open?.mode === 'delete' && <Remove what="Benutzer" name={of!.userid} note="Seine API-Tokens und Berechtigungen gehen mit verloren." onClose={close}
        onRemove={async () => { await api('DELETE', ['access', 'users', of!.userid]); await load() }} />}
    </Card>
  )
}

export function Tokens() {
  const { data, error, load } = useData<User[]>(['access', 'users'], { full: 1 })
  const [open, setOpen] = useState<Open<{ user: string; token: Token }>>()
  const [secret, setSecret] = useState<{ id: string; value: string }>()
  const close = () => setOpen(undefined)
  const of = open?.of
  const list = byName(data, (u) => u.userid).flatMap((u) => byName(u.tokens, (t) => t.tokenid).map((token) => ({ user: u.userid, token })))
  const path = (user: string, token: string) => ['access', 'users', user, 'token', token]
  const details: Field[] = [
    { key: 'privsep', label: 'Eigene Rechte statt der des Benutzers', type: 'check', value: String(of?.token.privsep ?? 1) },
    { key: 'expire', label: 'Läuft ab am', type: 'date', value: day(of?.token.expire), hint: 'Leer: nie' }, comment(of?.token.comment),
  ]
  return (
    <Card title="API-Tokens" error={error} tools={<button className="primary" disabled={!data} onClick={() => setOpen({ mode: 'new' })}>Hinzufügen</button>}>
      {secret && <div className="note" role="status"><p>Geheimnis von {secret.id}. Es ist nur jetzt sichtbar, speichere es gleich ab.</p><p className="print">{secret.value}</p><button onClick={() => setSecret(undefined)}>Verstanden</button></div>}
      <ul className="rows">{list.map((row) => (
        <li key={`${row.user}!${row.token.tokenid}`}>
          <div><strong>{row.user}!{row.token.tokenid}</strong><small>{row.token.privsep === 0 ? 'Rechte des Benutzers' : 'eigene Rechte'}{until(row.token.expire)}{row.token.comment && `, ${row.token.comment}`}</small></div>
          <button onClick={() => setOpen({ mode: 'edit', of: row })}>Bearbeiten</button>
          <button className="danger" onClick={() => setOpen({ mode: 'delete', of: row })}>Löschen</button>
        </li>
      ))}</ul>
      {data && !list.length && <p className="note">Noch keine API-Tokens</p>}
      {open?.mode === 'new' && <Form title="API-Token hinzufügen" action="Hinzufügen" onClose={close}
        fields={[
          { key: 'user', label: 'Benutzer', type: 'select', options: byName(data, (u) => u.userid).map((u) => [u.userid, u.userid]) },
          { key: 'token', label: 'Token-Name', required: true, pattern: '[A-Za-z][A-Za-z0-9._\\-]+', hint: 'Buchstaben, Ziffern, Punkt, _ und -' }, ...details,
        ]}
        onSave={async ({ user, token, ...rest }) => {
          const made = await api<{ value: string }>('POST', path(user, token), expiring(rest))
          setSecret({ id: `${user}!${token}`, value: made.value })
          await load()
        }} />}
      {open?.mode === 'edit' && <Form title={`${of!.user}!${of!.token.tokenid} bearbeiten`} fields={details} onClose={close}
        onSave={async (values) => { await api('PUT', path(of!.user, of!.token.tokenid), expiring(values)); await load() }} />}
      {open?.mode === 'delete' && <Remove what="API-Token" name={of!.token.tokenid} note="Programme, die ihn benutzen, verlieren sofort den Zugang." onClose={close}
        onRemove={async () => { await api('DELETE', path(of!.user, of!.token.tokenid)); await load() }} />}
    </Card>
  )
}

export function Groups() {
  const { data, error, load } = useData<Group[]>(['access', 'groups'])
  const [open, setOpen] = useState<Open<Group>>()
  const close = () => setOpen(undefined)
  const of = open?.of
  return (
    <Card title="Gruppen" error={error} tools={<button className="primary" onClick={() => setOpen({ mode: 'new' })}>Hinzufügen</button>}>
      <ul className="rows">{byName(data, (g) => g.groupid).map((g) => (
        <li key={g.groupid}>
          <div><strong>{g.groupid}</strong><small>{g.users ? g.users.split(',').join(', ') : 'keine Mitglieder'}{g.comment && `, ${g.comment}`}</small></div>
          <button onClick={() => setOpen({ mode: 'edit', of: g })}>Bearbeiten</button>
          <button className="danger" onClick={() => setOpen({ mode: 'delete', of: g })}>Löschen</button>
        </li>
      ))}</ul>
      {data && !data.length && <p className="note">Noch keine Gruppen</p>}
      {open?.mode === 'new' && <Form title="Gruppe hinzufügen" action="Hinzufügen" note="Mitglieder trägst du beim jeweiligen Benutzer ein." onClose={close}
        fields={[{ key: 'groupid', label: 'Name', required: true, pattern: '[A-Za-z0-9._\\-]+' }, comment()]}
        onSave={async (values) => { await api('POST', ['access', 'groups'], values); await load() }} />}
      {open?.mode === 'edit' && <Form title={`Gruppe ${of!.groupid} bearbeiten`} fields={[comment(of!.comment)]} onClose={close}
        onSave={async (values) => { await api('PUT', ['access', 'groups', of!.groupid], values); await load() }} />}
      {open?.mode === 'delete' && <Remove what="Gruppe" name={of!.groupid} note="Die Mitglieder verlieren die Rechte, die sie über die Gruppe haben." onClose={close}
        onRemove={async () => { await api('DELETE', ['access', 'groups', of!.groupid]); await load() }} />}
    </Card>
  )
}

export function Roles() {
  const { data, error, load } = useData<Role[]>(['access', 'roles'])
  const [open, setOpen] = useState<Open<Role>>()
  const close = () => setOpen(undefined)
  const of = open?.of
  // Die Rolle Administrator enthält alle Rechte, die diese Proxmox-Version kennt.
  const known = [...new Set((data ?? []).flatMap((r) => r.privs?.split(',') ?? []).filter(Boolean))].sort()
  const privs: Field = { key: 'privs', label: 'Rechte', type: 'multi', always: true, value: known.filter((p) => of?.privs?.split(',').includes(p)).join(','), options: known.map((p) => [p, p]) }
  return (
    <Card title="Rollen" error={error} tools={<button className="primary" disabled={!data} onClick={() => setOpen({ mode: 'new' })}>Hinzufügen</button>}>
      <ul className="rows">{byName(data, (r) => r.roleid).map((r) => (
        <li key={r.roleid}>
          <div><strong>{r.roleid}</strong><small>{r.special ? 'eingebaut, ' : ''}{r.privs ? r.privs.split(',').join(', ') : 'keine Rechte'}</small></div>
          {!r.special && <><button onClick={() => setOpen({ mode: 'edit', of: r })}>Bearbeiten</button>
            <button className="danger" onClick={() => setOpen({ mode: 'delete', of: r })}>Löschen</button></>}
        </li>
      ))}</ul>
      {open?.mode === 'new' && <Form title="Rolle hinzufügen" action="Hinzufügen" onClose={close}
        fields={[{ key: 'roleid', label: 'Name', required: true, pattern: '[A-Za-z0-9._\\-]+' }, privs]}
        onSave={async (values) => { await api('POST', ['access', 'roles'], values); await load() }} />}
      {open?.mode === 'edit' && <Form title={`Rolle ${of!.roleid} bearbeiten`} fields={[privs]} onClose={close}
        onSave={async (values) => { await api('PUT', ['access', 'roles', of!.roleid], values); await load() }} />}
      {open?.mode === 'delete' && <Remove what="Rolle" name={of!.roleid} note="Alle Berechtigungen mit dieser Rolle fallen weg." onClose={close}
        onRemove={async () => { await api('DELETE', ['access', 'roles', of!.roleid]); await load() }} />}
    </Card>
  )
}

const kinds = { user: 'Benutzer', group: 'Gruppe', token: 'API-Token' }

/** paths sind Vorschläge für den Pfad, eintippen kann man jeden. */
export function Permissions({ paths }: { paths: string[] }) {
  const { data, error, load } = useData<Entry[]>(['access', 'acl'])
  const users = useData<User[]>(['access', 'users'], { full: 1 })
  const groups = useData<Group[]>(['access', 'groups'])
  const roles = useData<Role[]>(['access', 'roles'])
  const { busy, run, note } = useAction(load)
  const [adding, setAdding] = useState(false)
  const who: [string, string][] = [
    ...byName(groups.data, (g) => g.groupid).map((g): [string, string] => [`groups:${g.groupid}`, `Gruppe ${g.groupid}`]),
    ...byName(users.data, (u) => u.userid).flatMap((u): [string, string][] => [[`users:${u.userid}`, u.userid], ...(u.tokens ?? []).map((t): [string, string] => [`tokens:${u.userid}!${t.tokenid}`, `Token ${u.userid}!${t.tokenid}`])]),
  ]
  const remove = (e: Entry) => confirm(`${e.roleid} auf ${e.path} für ${e.ugid} entfernen?`)
    && run(() => api('PUT', ['access', 'acl'], { path: e.path, roles: e.roleid, [`${e.type}s`]: e.ugid, delete: 1 }), 'Berechtigung entfernt')
  return (
    <Card title="Berechtigungen" error={error} tools={<button className="primary" disabled={!who.length || !roles.data} onClick={() => setAdding(true)}>Hinzufügen</button>}>
      {note}
      <ul className="rows">{byName(data, (e) => `${e.path} ${e.ugid}`).map((e) => (
        <li key={`${e.path} ${e.type} ${e.ugid} ${e.roleid}`}>
          <div><strong>{e.path}</strong><small>{kinds[e.type]} {e.ugid}: {e.roleid}{e.propagate === 0 ? ', nur hier' : ', auch darunter'}</small></div>
          <button className="danger" disabled={busy} onClick={() => remove(e)}>Entfernen</button>
        </li>
      ))}</ul>
      {data && !data.length && <p className="note">Noch keine Berechtigungen. root@pam darf immer alles.</p>}
      {adding && <Form title="Berechtigung hinzufügen" action="Hinzufügen" onClose={() => setAdding(false)}
        fields={[
          { key: 'path', label: 'Pfad', required: true, pattern: '\\/.*', suggest: paths, hint: '/ gilt für alles, /vms/101 nur für diesen Gast' },
          { key: 'who', label: 'Für', type: 'select', options: who },
          { key: 'roles', label: 'Rolle', type: 'select', options: byName(roles.data, (r) => r.roleid).map((r) => [r.roleid, r.roleid]) },
          { key: 'propagate', label: 'Gilt auch für alles darunter', type: 'check', value: '1' },
        ]}
        onSave={async ({ who, ...rest }) => { const at = who.indexOf(':'); await api('PUT', ['access', 'acl'], { ...rest, [who.slice(0, at)]: who.slice(at + 1) }); await load() }} />}
    </Card>
  )
}

const realmTypes: Record<string, { name: string; fields: Field[] }> = {
  ldap: { name: 'LDAP', fields: [
    { key: 'server1', label: 'Server', required: true }, { key: 'base_dn', label: 'Basis-DN', required: true, hint: 'Etwa ou=people,dc=firma,dc=de' }, { key: 'user_attr', label: 'Attribut für den Benutzernamen', required: true, hint: 'Meist uid' },
    { key: 'bind_dn', label: 'Bind-DN', hint: 'Leer: anonym' }, { key: 'password', label: 'Bind-Passwort', type: 'password' },
    { key: 'mode', label: 'Verbindung', type: 'select', options: [['ldaps', 'LDAPS'], ['ldap+starttls', 'STARTTLS'], ['ldap', 'Unverschlüsselt']] },
  ] },
  ad: { name: 'Active Directory', fields: [
    { key: 'server1', label: 'Server', required: true }, { key: 'domain', label: 'Domäne', required: true, hint: 'Etwa firma.local' },
    { key: 'bind_dn', label: 'Bind-DN', hint: 'Nur für den Abgleich nötig' }, { key: 'password', label: 'Bind-Passwort', type: 'password' },
    { key: 'mode', label: 'Verbindung', type: 'select', options: [['ldaps', 'LDAPS'], ['ldap+starttls', 'STARTTLS'], ['ldap', 'Unverschlüsselt']] },
  ] },
  openid: { name: 'OpenID Connect', fields: [
    { key: 'issuer-url', label: 'Aussteller-URL', required: true, pattern: 'https?://.+' }, { key: 'client-id', label: 'Client-ID', required: true }, { key: 'client-key', label: 'Client-Geheimnis', type: 'password' },
    { key: 'autocreate', label: 'Benutzer beim ersten Anmelden anlegen', type: 'check', value: '0' },
  ] },
}

export function Realms() {
  const { data, error, load } = useData<Realm[]>(['access', 'domains'])
  const { busy, run, note } = useAction(load)
  const [open, setOpen] = useState<Open<Realm>>()
  const close = () => setOpen(undefined)
  const of = open?.of
  const kind = realmTypes[open?.mode ?? '']
  const sync = (r: Realm) => confirm(`Benutzer und Gruppen aus ${r.realm} übernehmen? Vorhandene werden aktualisiert, gelöscht wird nichts.`)
    && run(() => api('POST', ['access', 'domains', r.realm, 'sync'], { scope: 'both', 'enable-new': 1, 'remove-vanished': 'none' }, true), `${r.realm} abgeglichen`)
  return (
    <Card title="Realms" error={error} tools={<select aria-label="Realm hinzufügen" value="" onChange={(e) => setOpen({ mode: e.target.value })}>
      <option value="" disabled>Hinzufügen</option>{Object.entries(realmTypes).map(([v, t]) => <option key={v} value={v}>{t.name}</option>)}</select>}>
      {note}
      <ul className="rows">{byName(data, (r) => r.realm).map((r) => (
        <li key={r.realm}>
          <div><strong>{r.realm}</strong><small>{realmTypes[r.type]?.name ?? r.type}{r.default ? ', Vorauswahl bei der Anmeldung' : ''}{r.comment && `, ${r.comment}`}</small></div>
          {(r.type === 'ldap' || r.type === 'ad') && <button disabled={busy} onClick={() => sync(r)}>Abgleichen</button>}
          <button onClick={() => setOpen({ mode: 'edit', of: r })}>Bearbeiten</button>
          {r.type in realmTypes && <button className="danger" onClick={() => setOpen({ mode: 'delete', of: r })}>Löschen</button>}
        </li>
      ))}</ul>
      {kind && <Form title={`${kind.name} hinzufügen`} action="Hinzufügen" onClose={close}
        fields={[{ key: 'realm', label: 'Name des Realms', required: true, pattern: '[A-Za-z][A-Za-z0-9._\\-]+' }, ...kind.fields, comment()]}
        onSave={async (values) => { await api('POST', ['access', 'domains'], { type: open!.mode, ...values }); await load() }} />}
      {open?.mode === 'edit' && <Form title={`Realm ${of!.realm} bearbeiten`} onClose={close}
        fields={[comment(of!.comment), { key: 'default', label: 'Vorauswahl bei der Anmeldung', type: 'check', value: String(of!.default ?? 0) }]}
        onSave={async (values) => { await api('PUT', ['access', 'domains', of!.realm], values); await load() }} />}
      {open?.mode === 'delete' && <Remove what="Realm" name={of!.realm} note="Alle Benutzer dieses Realms können sich danach nicht mehr anmelden." onClose={close}
        onRemove={async () => { await api('DELETE', ['access', 'domains', of!.realm]); await load() }} />}
    </Card>
  )
}
