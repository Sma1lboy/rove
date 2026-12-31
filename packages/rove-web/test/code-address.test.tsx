import { afterAll, beforeEach, expect, test } from "bun:test"
import type { ScreenBlock } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { renderToStaticMarkup } from "react-dom/server"

const had = Object.getOwnPropertyDescriptor(globalThis, "window")
let touch = false
Object.defineProperty(globalThis, "window", {
  configurable: true,
  writable: true,
  value: {
    innerWidth: 1440,
    setTimeout,
    matchMedia: (query: string) => ({
      matches: touch && query.includes("coarse"),
      addEventListener() {},
      removeEventListener() {},
    }),
  },
})
afterAll(() => {
  if (had) Object.defineProperty(globalThis, "window", had)
  else Reflect.deleteProperty(globalThis, "window")
})
beforeEach(() => {
  touch = false
})
const { MarkdownView } = await import("../src/transcript/markdown-view.tsx")
const { ScreenBlocks } = await import("../src/transcript/screen-chat-view.tsx")

const plain = (html: string) => html.replace(/ class="[^"]*"/g, "")
const saved = (source: string, props: { needle?: string; rise?: boolean } = {}) =>
  plain(renderToStaticMarkup(<MarkdownView source={source} {...props} />))
const onScreen = (blocks: readonly ScreenBlock[], working = false) =>
  plain(
    renderToStaticMarkup(
      <ScreenBlocks blocks={blocks} details={new Map()} menu={null} onAnswer={() => {}} working={working} />,
    ),
  )
const said = (code: string, after = " now"): ScreenBlock => ({
  kind: "text",
  parts: [
    { kind: "para", inline: [{ text: "Open " }, { text: code, code: true }, ...(after ? [{ text: after }] : [])] },
  ],
})
const link = (href: string, shown: string) =>
  new RegExp(`<a href="${RegExp.escape(href)}"[^>]*><code>${RegExp.escape(shown)}</code></a>`)

test.each([
  ["http://localhost:8787/skinshop/weather-arcade/", "http://localhost:8787/skinshop/weather-arcade/", true],
  ["http://192.168.1.20:8080/x", "http://192.168.1.20:8080/x", true],
  ["http://10.0.0.7/", "http://10.0.0.7/", true],
  ["http://name.local:5173/", "http://name.local:5173/", true],
  ["https://example.com/docs?a=1", "https://example.com/docs?a=1", false],
  ["localhost:8787/x", "http://localhost:8787/x", true],
  ["localhost/x", "http://localhost/x", true],
  ["127.0.0.1:3000", "http://127.0.0.1:3000/", true],
  ["192.168.1.20:8080/x", "http://192.168.1.20:8080/x", true],
  ["name.local:5173", "http://name.local:5173/", true],
])("%s in backticks is a link that still looks like code", (text, href, local) => {
  for (const html of [saved(`Open \`${text}\` now`), onScreen([said(text)])]) {
    expect(html).toMatch(link(href, text))
    expect(html).toContain('draggable="false"')
    expect(html.includes('data-local-browser="true"')).toBe(local)
  }
})

test.each([
  "curl http://localhost:3000",
  "http://localhost:3000 http://localhost:4000",
  "8787/trophy/",
  "file.ts:12",
  "node:fs",
  "foo.local",
  "localhost",
  "1.4.2",
  "10.0.0.7",
  "10.0.0.0/8",
  "192.168.1.0/24",
  "localhost:5432:5432",
  "http://localhost:<port>/",
  "http://localhost:87…",
  "example.com:8080/x",
  "~/.local/bin",
])("%s in backticks stays plain code", (text) => {
  for (const html of [saved(`Open \`${text}\` now`), onScreen([said(text)])]) {
    expect(html).toContain("<code>")
    expect(html).not.toContain("<a ")
  }
})

test("a code block is no link, and code inside a link stays that link", () => {
  expect(saved("```\nhttp://localhost:3000\n```")).not.toContain("<a ")
  const html = saved("[`http://localhost:3000`](https://example.com/)")
  expect(html.match(/<a /g)?.length).toBe(1)
  expect(html).toContain('href="https://example.com/"')
})

test("search marks the words inside an address, and it stays a link", () => {
  const html = saved("Open `http://localhost:8787/trophy/`", { needle: "trophy" })
  expect(html).toContain('<mark data-hit="">trophy</mark>/</code></a>')
})

test("an address is a link once it is written to its end", () => {
  expect(saved("Open `http://localhost:87", { rise: true })).not.toContain("<a ")
  expect(saved("Open `http://localhost:8787/x`", { rise: true })).toMatch(
    link("http://localhost:8787/x", "http://localhost:8787/x"),
  )
  expect(onScreen([said("http://localhost:87", "")], true)).not.toContain("<a ")
  expect(onScreen([said("http://localhost:8787/x")], true)).toContain("<a ")
  expect(onScreen([said("http://localhost:8787/x", "")])).toContain("<a ")
})

test("on a touch screen it is a link without an address, so a long press selects its text", () => {
  touch = true
  for (const html of [saved("Open `http://localhost:8787/x` now"), onScreen([said("http://localhost:8787/x")])]) {
    expect(html).toMatch(/<a role="link" tabindex="0"[^>]*><code>http:\/\/localhost:8787\/x<\/code><\/a>/i)
    expect(html).not.toContain("href=")
  }
})
