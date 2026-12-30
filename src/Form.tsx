import { useEffect, useRef, useState, type FormEvent } from 'react'

export type Field = {
  key: string; label: string; value?: string; hint?: string; required?: boolean; pattern?: string; min?: number; suggest?: string[]
  /** check ergibt 1 oder 0, multi eine Liste mit Kommas. */
  type?: 'text' | 'password' | 'email' | 'number' | 'date' | 'select' | 'check' | 'multi'
  options?: [value: string, label: string][]
}

/** Ein Fenster mit Eingabefeldern. onSave bekommt nur, was sich gegenüber value geändert hat. Bei einem Fehler bleibt es offen. */
export function Form({ title, fields, action = 'Speichern', note, onSave, onClose }: { title: string; fields: Field[]; action?: string; note?: string; onSave(values: Record<string, string>): Promise<unknown>; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { box.current?.showModal() }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const read = (f: Field) => (f.type === 'check' ? (form.has(f.key) ? '1' : '0') : f.type === 'password' ? String(form.get(f.key)) : form.getAll(f.key).join(',').trim())
    const changed = fields.map((f) => [f.key, read(f), f.value ?? '']).filter(([, now, before]) => now !== before).map(([key, now]) => [key, now])
    setBusy(true); setError('')
    try { await onSave(Object.fromEntries(changed)); box.current?.close() } catch (e) { setError(String(e)); setBusy(false) }
  }

  return (
    <dialog ref={box} onClose={onClose} className="window form" aria-label={title}>
      <h2>{title}</h2>
      <form onSubmit={save}>
        <div className="body">
          {note && <p className="hint">{note}</p>}
          {fields.map((f) => f.type === 'multi' ? (
            <fieldset key={f.key}><legend>{f.label}</legend>
              {f.options!.map(([v, l]) => <label key={v} className="check"><input type="checkbox" name={f.key} value={v} defaultChecked={f.value?.split(',').includes(v)} />{l}</label>)}
              {!f.options!.length && <p className="hint">Noch keine vorhanden</p>}
            </fieldset>
          ) : f.type === 'check' ? (
            <label key={f.key} className="check"><input type="checkbox" name={f.key} defaultChecked={f.value === '1'} />{f.label}</label>
          ) : (
            <label key={f.key}><span>{f.label}</span>
              <div>
                {f.type === 'select'
                  ? <select name={f.key} defaultValue={f.value} required={f.required}>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  : <input name={f.key} type={f.type ?? 'text'} defaultValue={f.value} required={f.required} pattern={f.pattern} minLength={f.min} list={f.suggest && `list-${f.key}`} autoCapitalize="none" autoComplete={f.type === 'password' ? 'new-password' : 'off'} spellCheck={false} />}
                {f.suggest && <datalist id={`list-${f.key}`}>{f.suggest.map((s) => <option key={s} value={s} />)}</datalist>}
                {f.hint && <small className="hint">{f.hint}</small>}
              </div>
            </label>
          ))}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
        <div className="bar">
          <button type="button" onClick={() => box.current?.close()}>Abbrechen</button>
          <button className="primary" disabled={busy}>{busy ? 'Läuft' : action}</button>
        </div>
      </form>
    </dialog>
  )
}

/** Löschen erst, wenn der Name eingetippt ist. */
export function Remove({ what, name, note, onRemove, onClose }: { what: string; name: string; note?: string; onRemove(): Promise<unknown>; onClose(): void }) {
  return <Form title={`${what} löschen`} action="Löschen" note={note} onClose={onClose}
    fields={[{ key: 'typed', label: `Zum Bestätigen „${name}“ eingeben`, required: true }]}
    onSave={async ({ typed }) => { if (typed !== name) throw 'Die Eingabe stimmt nicht überein.'; await onRemove() }} />
}
