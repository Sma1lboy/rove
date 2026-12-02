import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

const parseSource = readFileSync(new URL("../changelog-parse.js", import.meta.url), "utf8")
const source = readFileSync(new URL("../changelog.js", import.meta.url), "utf8")

function runChangelog(releases, lang = "en") {
  let html = ""
  const attrs = {}
  const listeners = {}
  const statusLabel = { textContent: "" }
  const statusMsg = { innerHTML: "" }
  const totalLine = { innerHTML: "" }
  const langToggle = {
    textContent: "",
    addEventListener(name, cb) {
      listeners[name] = cb
    },
  }
  const scopeNodes = () =>
    [...html.matchAll(/<span class="scope-t" data-scope="([^"]+)">([^<]*)<\/span>/g)].map((m) => ({
      scope: m[1],
      text: m[2],
      getAttribute: (k) => (k === "data-scope" ? m[1] : null),
      set textContent(v) {
        const escaped = String(v).replace(/&/g, "&amp;")
        html = html.replace(
          `<span class="scope-t" data-scope="${m[1]}">${this.text}</span>`,
          `<span class="scope-t" data-scope="${m[1]}">${escaped}</span>`,
        )
        this.text = escaped
      },
    }))
  const bumpNodes = () =>
    [...html.matchAll(/<p class="grp" data-bump="([^"]+)">([^<]*)<\/p>/g)].map((m) => ({
      bump: m[1],
      text: m[2],
      getAttribute: (k) => (k === "data-bump" ? m[1] : null),
      set textContent(v) {
        html = html.replace(
          `<p class="grp" data-bump="${m[1]}">${this.text}</p>`,
          `<p class="grp" data-bump="${m[1]}">${v}</p>`,
        )
        this.text = v
      },
    }))

  const revBody = {
    get innerHTML() {
      return html
    },
    set innerHTML(v) {
      html = v
    },
    querySelectorAll: (sel) => (sel === ".rel" ? [{}, {}, {}] : []),
  }
  const loading = { querySelector: () => statusLabel }
  const byId = { revBody, loading, revStatusMsg: statusMsg, revTotal: totalLine, langToggle }

  let resolveFetch
  const fetchPromise = new Promise((r) => {
    resolveFetch = r
  })
  const document = {
    title: "",
    documentElement: {
      lang,
      setAttribute: (k, v) => {
        attrs[k] = v
      },
    },
    getElementById: (id) => byId[id] ?? null,
    querySelector: () => null,
    querySelectorAll: (sel) => {
      if (sel === ".scope-t[data-scope]") return scopeNodes()
      if (sel === ".grp[data-bump]") return bumpNodes()
      return []
    },
  }
  runInNewContext(`${parseSource};\n${source}`, {
    document,
    navigator: { language: lang },
    location: { search: `?lang=${lang}` },
    URLSearchParams,
    localStorage: { getItem: () => null, setItem: () => {} },
    fetch: () => fetchPromise,
  })
  resolveFetch({
    ok: true,
    status: 200,
    headers: { get: () => "" },
    json: async () => releases,
  })
  return {
    ready: async () => {
      await fetchPromise
      await new Promise((r) => setImmediate(r))
    },
    html: () => html,
    toggleLang: () => listeners.click?.(),
  }
}

const PR = "[#2531](https://github.com/Sma1lboy/rove/pull/2531) [`b5e337b`](https://github.com/Sma1lboy/rove/commit/b5e337b)"

test("groups a patch-only release by client scope, drops Patch Changes and inline tags, and swaps scope headings on lang toggle", async () => {
  const ctx = runChangelog([
    {
      tag_name: "v0.9.311",
      published_at: "2026-12-01T00:00:00Z",
      body: [
        "### Patch Changes",
        "",
        `- ${PR} **ios** iPhone pairs several Macs. — [@Sma1lboy](https://github.com/Sma1lboy)`,
        "",
        `- [#2511](https://github.com/Sma1lboy/rove/pull/2511) **tui** Files pane shows paused rebase. — [@Sma1lboy](https://github.com/Sma1lboy)`,
        "",
        `- [#2529](https://github.com/Sma1lboy/rove/pull/2529) **web** Chat keeps every paragraph. — [@Sma1lboy](https://github.com/Sma1lboy)`,
        "",
        `- [#2514](https://github.com/Sma1lboy/rove/pull/2514) **tui · web · cli** Plugin writes serialize. — [@Sma1lboy](https://github.com/Sma1lboy)`,
        "",
        `- [#2498](https://github.com/Sma1lboy/rove/pull/2498) **cli** Help matches accepted verbs. — [@Sma1lboy](https://github.com/Sma1lboy)`,
        "",
        `- [#2400](https://github.com/Sma1lboy/rove/pull/2400) fix(android): reconnects after sleep.`,
        "",
        `- [#2399](https://github.com/Sma1lboy/rove/pull/2399) Untagged note.`,
      ].join("\n"),
    },
  ])
  await ctx.ready()
  const out = ctx.html()
  assert.doesNotMatch(out, /Patch changes/i)
  assert.doesNotMatch(out, /<b>web<\/b>|<b>ios<\/b>|<b>tui/)
  assert.match(out, /data-scope="web">Web<\/span><span class="scope-c">2<\/span>/)
  assert.match(out, /data-scope="tui">Terminal \(TUI\)<\/span><span class="scope-c">1<\/span>/)
  assert.match(out, /data-scope="ios">Phone &amp; iPhone app<\/span><span class="scope-c">1<\/span>/)
  assert.match(out, /data-scope="android">Android app<\/span><span class="scope-c">1<\/span>/)
  assert.match(out, /data-scope="cli">Command line<\/span><span class="scope-c">1<\/span>/)
  assert.match(out, /data-scope="other">Other<\/span><span class="scope-c">1<\/span>/)
  assert.ok(out.indexOf('data-scope="web"') < out.indexOf('data-scope="tui"'))
  assert.ok(out.indexOf('data-scope="tui"') < out.indexOf('data-scope="ios"'))
  assert.ok(out.indexOf('data-scope="ios"') < out.indexOf('data-scope="android"'))
  assert.ok(out.indexOf('data-scope="android"') < out.indexOf('data-scope="cli"'))
  assert.ok(out.indexOf('data-scope="cli"') < out.indexOf('data-scope="other"'))

  ctx.toggleLang()
  const zh = ctx.html()
  assert.match(zh, /data-scope="web">网页端<\/span>/)
  assert.match(zh, /data-scope="tui">终端 \(TUI\)<\/span>/)
  assert.match(zh, /data-scope="ios">手机与 iPhone 应用<\/span>/)
  assert.match(zh, /data-scope="cli">命令行<\/span>/)
})

test("keeps bump headings when a release includes minor changes and nests scope sections inside each bump", async () => {
  const ctx = runChangelog([
    {
      tag_name: "v0.10.0",
      published_at: "2026-12-02T00:00:00Z",
      body: [
        "### Minor Changes",
        "",
        `- ${PR} **web** New workspace switcher.`,
        "",
        "### Patch Changes",
        "",
        `- [#2511](https://github.com/Sma1lboy/rove/pull/2511) **tui** Fix flicker.`,
      ].join("\n"),
    },
  ])
  await ctx.ready()
  const out = ctx.html()
  assert.match(out, /data-bump="minor">Minor changes<\/p>/)
  assert.match(out, /data-bump="patch">Patch changes<\/p>/)
  assert.ok(out.indexOf('data-bump="minor"') < out.indexOf('data-scope="web"'))
  assert.ok(out.indexOf('data-bump="patch"') < out.indexOf('data-scope="tui"'))

  ctx.toggleLang()
  const zh = ctx.html()
  assert.match(zh, /data-bump="minor">功能更新<\/p>/)
  assert.match(zh, /data-bump="patch">补丁更新<\/p>/)
})

test("omits scope headings on legacy untagged releases", async () => {
  const ctx = runChangelog([
    {
      tag_name: "v0.9.198",
      published_at: "2026-09-11T00:00:00Z",
      body: [
        "### Patch Changes",
        "",
        `- [#989](https://github.com/Sma1lboy/rove/pull/989) Rove drives pi and omp.`,
      ].join("\n"),
    },
  ])
  await ctx.ready()
  const out = ctx.html()
  assert.doesNotMatch(out, /scope-h/)
  assert.doesNotMatch(out, /data-scope/)
  assert.match(out, /#989/)
})
