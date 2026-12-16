import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

function copyOf(source) {
  const body = (lang) => source.split(`var ${lang} = {`)[1].split(/\n {2,4}\};/)[0]
  const keys = (lang) => new Set([...body(lang).matchAll(/'([\w.-]+)': ['"]/g)].map((m) => m[1]))
  return { en: keys('en'), zh: keys('zh') }
}

const PAGES = [
  ['mods.html', 'mods.html', 'marketplace.js'],
  ['bots.js', 'bots.html', 'bots.js'],
  ['index.js', 'index.html', 'index.js'],
]

for (const [dict, page, script] of PAGES) {
  test(`${page}: every string it asks for exists in both languages`, () => {
    const { en, zh } = copyOf(read(dict))
    const wanted = [
      ...[...read(page).matchAll(/data-(?:i18n(?:-html|-label)?|next)="([\w.-]+)"/g)].map((m) => m[1]),
      ...[...read(script).matchAll(/\bt\('([\w.-]+\w)'\)/g)].map((m) => m[1]),
    ]
    assert.ok(wanted.length > 10)
    assert.deepEqual(wanted.filter((key) => !en.has(key)), [])
    assert.deepEqual(wanted.filter((key) => !zh.has(key)), [])
  })
}

test('every official bot on /bots has its job and sample chat in both languages', () => {
  const { en, zh } = copyOf(read('bots.js'))
  for (const bot of JSON.parse(read('bots.json')).filter((b) => b.official)) {
    for (const part of ['tag', 'q', 'a']) {
      assert.ok(en.has(`bot.${part}.${bot.id}`), `en ${part} of ${bot.id}`)
      assert.ok(zh.has(`bot.${part}.${bot.id}`), `zh ${part} of ${bot.id}`)
    }
  }
})
