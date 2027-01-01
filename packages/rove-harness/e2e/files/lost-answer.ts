import { writeFile } from "node:fs/promises"
import type { Page } from "@playwright/test"
import { type Edge, WIDE, bytes, openEditor, until } from "./edge-page.ts"
import type { Scene } from "./edges.ts"
import { pickEncoding } from "./large.ts"

const CHARS = 3_700_000
const BOM = "\xef\xbb\xbf"
const lines = (words: string, end: string) => {
  const one = (i: number) => `line ${String(i).padStart(6, "0")} ${words} and enough other words to fill it${end}`
  return Array.from({ length: Math.floor(CHARS / one(0).length) }, (_, i) => one(i)).join("")
}

interface Kind {
  readonly name: string
  readonly start: string
  readonly words: string
  readonly end: string
  readonly pick?: string
}

const KINDS: readonly Kind[] = [
  { name: "UTF-8", start: "", words: "plain", end: "\n" },
  { name: "UTF-8 with a mark and CRLF", start: BOM, words: "\xe5\x9f\x8e", end: "\r\n" },
  { name: "GB18030 and CRLF", start: "", words: "\xb3\xc7\xca\xd0", end: "\r\n", pick: "GBK / GB18030" },
]

const TYPED_SINCE = " two"
const draftKept = (page: Page, whole: number) =>
  page.evaluate(async ([more, whole]) => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const open = indexedDB.open("rove.web.longDrafts")
      open.onsuccess = () => done(open.result)
      open.onerror = () => fail(open.error)
    })
    const heads = await new Promise<{ chars: number; sent?: { chars: number } }[]>((done, fail) => {
      const all = db.transaction("heads").objectStore("heads").getAll()
      all.onsuccess = () => done(all.result)
      all.onerror = () => fail(all.error)
    })
    db.close()
    return heads.some(({ chars, sent }) => chars === (sent ? sent.chars + more : whole))
  }, [TYPED_SINCE.length, whole] as const)

async function typedAfterLostAnswer({ browser, at, check }: Edge, file: (name: string, text: string) => Promise<string>, kind: Kind, id: string) {
  const path = await file(`lost-${id}.txt`, "soon")
  const before = kind.start + lines(kind.words, kind.end)
  const editor = await openEditor(await browser.newContext(WIDE), at, path)
  await writeFile(path, Buffer.from(before, "latin1"))
  if (kind.pick) await pickEncoding(editor.page, kind.pick)
  check(`${kind.name}: the file opens`, await editor.shows("line 000000", 40_000))
  const dropped = editor.loseSaveAnswers(true)
  await editor.type("!")
  const saved = `${before}!`
  check(`${kind.name}: the save reaches the disk`, await until(async () => (await bytes(path)) === saved, 40_000))
  check(`${kind.name}: and its answer is lost`, await until(() => dropped() === 1), dropped())
  await editor.type(TYPED_SINCE, "Home")
  const both = `${kind.start}${TYPED_SINCE}${saved.slice(kind.start.length)}`
  const whole = new TextDecoder(kind.pick ? "gb18030" : "utf-8").decode(Buffer.from(both, "latin1")).length
  check(`${kind.name}: text typed since is kept in the browser or already on disk`, await until(async () => (await draftKept(editor.page, whole)) || (await bytes(path)) === both, 20_000))
  editor.loseSaveAnswers(false)
  return { path, saved, editor }
}

export const LOST: readonly Scene[] = [
  ...KINDS.map((kind, i): Scene => [`answer is lost, ${kind.name}`, async (edge, file) => {
    const { path, saved, editor } = await typedAfterLostAnswer(edge, file, kind, String(i))
    edge.check(`${kind.name}: a reload then asks nothing`, !(await editor.reload()))
    edge.check(`${kind.name}: the text survives a reload`, await editor.shows(" two", 20_000))
    const want = `${kind.start} two${saved.slice(kind.start.length)}`
    edge.check(`${kind.name}: and is saved, as the page knows its own save`, await until(async () => (await bytes(path)) === want, 40_000), await editor.conflict(0))
  }]),
  ["answer is lost, then someone else changes one letter", async (edge, file) => {
    const { path, saved, editor } = await typedAfterLostAnswer(edge, file, KINDS[0] as Kind, "theirs")
    const theirs = saved.replace("line 000100 plain", "line 000100 plane")
    edge.check("their change is as long as the text it replaces", theirs !== saved && theirs.length === saved.length)
    await writeFile(path, theirs)
    await editor.reload()
    edge.check("a change by someone else after a lost answer is asked about", await editor.conflict(20_000))
    edge.check("the typed text is still in the editor", await editor.shows(" two"))
    edge.check("and theirs is still on disk", (await bytes(path)) === theirs)
  }],
]
