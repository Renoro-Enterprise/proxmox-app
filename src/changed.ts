import type { Field } from './Form'

/** Was sich gegenüber value geändert hat, dazu alle Felder mit always. */
export function changed(fields: Field[], form: FormData): Record<string, string> {
  const read = (f: Field) => (f.type === 'check' ? (form.has(f.key) ? '1' : '0') : f.type === 'password' ? String(form.get(f.key)) : form.getAll(f.key).join(',').trim())
  return Object.fromEntries(fields.map((f) => ({ f, now: read(f) })).filter(({ f, now }) => f.always || now !== (f.value ?? '')).map(({ f, now }) => [f.key, now]))
}
