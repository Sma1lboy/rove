import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../bots.js', import.meta.url), 'utf8')

async function open(list, hash = '') {
  const els = {}
  const el = (id) => (els[id] ??= { innerHTML: '', children: [], setAttribute() {}, addEventListener() {} })
  const on = {}
  const location = { search: '?lang=en', hash }
  const window = { scrollY: 0, scrollTo() {}, addEventListener: (type, fn) => { on[type] = fn } }
  vm.runInNewContext(source, {
    URLSearchParams,
    location,
    window,
    navigator: { language: 'en' },
    localStorage: { getItem: () => null, setItem() {} },
    history: { replaceState() {} },
    document: {
      documentElement: {},
      getElementById: (id) => (['grid', 'pick', 'sample'].includes(id) ? el(id) : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    fetch: async (url) => ({ ok: url === '/bots.json', status: 200, json: async () => list }),
  })
  await new Promise((done) => setTimeout(done, 0))
  return { els, pick: (id) => { location.hash = `#${id}`; on.hashchange() } }
}

test('a listed bot without a package cannot be copied and leaves the others usable', async () => {
  const good = { id: 'morning-brief', name: 'Morning Brief', package: '/bots/morning-brief.json', official: true }
  for (const broken of [{ id: 'lost', name: 'Lost' }, { id: 'lost', name: 'Lost', package: null }, { id: 'lost', name: 'Lost', package: 7 }]) {
    const { els, pick } = await open([null, {}, broken, good], '#lost')
    assert.match(els.pick.innerHTML, /Lost/)
    assert.match(els.pick.innerHTML, /cannot be installed/)
    assert.doesNotMatch(els.pick.innerHTML, /data-cmd|data-read/)
    assert.match(els.grid.innerHTML, /data-id="morning-brief"/)
    pick('morning-brief')
    assert.match(els.pick.innerHTML, /data-cmd="rove bot install https:\/\/rove\.run\/bots\/morning-brief\.json"/)
  }
})
