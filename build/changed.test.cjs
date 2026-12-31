const assert = require('node:assert')
const test = require('node:test')
const { changed } = require('../src/changed.ts')

const form = (...entries) => { const data = new FormData(); for (const [key, value] of entries) data.append(key, value); return data }

test('Nur Geändertes wird gesendet', () => {
  const fields = [{ key: 'comment', value: 'alt' }, { key: 'email' }, { key: 'enable', type: 'check', value: '1' }, { key: 'password', type: 'password' }]
  assert.deepStrictEqual(changed(fields, form(['comment', 'alt '], ['email', ''], ['enable', 'on'], ['password', ''])), {})
  assert.deepStrictEqual(changed(fields, form(['comment', ''], ['email', 'a@b.de'], ['password', ' x '])), { comment: '', email: 'a@b.de', enable: '0', password: ' x ' })
})

test('Eine Rolle behält ihre Rechte, wenn nichts geändert wurde', () => {
  const privs = [{ key: 'privs', type: 'multi', value: 'VM.Audit,VM.PowerMgmt', always: true }]
  assert.deepStrictEqual(changed(privs, form(['privs', 'VM.Audit'], ['privs', 'VM.PowerMgmt'])), { privs: 'VM.Audit,VM.PowerMgmt' })
  assert.deepStrictEqual(changed(privs, form()), { privs: '' })
})
