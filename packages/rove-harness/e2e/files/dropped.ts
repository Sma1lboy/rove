import { writeFile } from "node:fs/promises"
import type { Page } from "@playwright/test"
import { type Edge, WIDE, drop, openEditor, until, utf8 } from "./edge-page.ts"
import type { Scene } from "./edges.ts"

const ROUNDS = 5
const LINE = "a line of the file that is long enough to count\n"
const note = async (page: Page) => (await page.locator("section[data-kind='browser'] output").filter({ visible: true }).allInnerTexts()).join(" | ") || "nothing"
const short = (s: string | null) => (s === null ? "gone" : s.length > 90 ? `${s.slice(0, 40)}...${s.slice(-40)} (${s.length})` : s)

async function again(edge: Edge, page: Page, path: string, say: (s: string) => void) {
  const context = page.context()
  await page.close({ runBeforeUnload: false })
  drop.left = 0
  const next = await openEditor(context, edge.at, path)
  await Bun.sleep(8000)
  const conflict = await next.conflict(0)
  say(`opened again: conflict ${conflict}, note "${await note(next.page)}", editor "${short(await next.text())}", disk "${short(await utf8(path))}"`)
  return { next, conflict, text: await next.text(), disk: (await utf8(path)) ?? "" }
}

const rounds = (name: string, run: (edge: Edge, file: (name: string, text: string) => Promise<string>, n: number, say: (s: string) => void) => Promise<void>): Scene[] =>
  Array.from({ length: ROUNDS }, (_, i): Scene => [
    `dropped: ${name} ${i + 1}`,
    async (edge, file) => {
      drop.left = drop.lost = 0
      drop.more = false
      const named = { ...edge, check: (what: string, ok: boolean, detail?: unknown) => edge.check(`${name} ${i + 1}: ${what}`, ok, detail) }
      await run(named, file, i + 1, (s) => console.log(`  ${name} ${i + 1}: ${s}`))
    },
  ])

const ALL: readonly Scene[] = [
  ...rounds("save answer", async (edge, file, n, say) => {
    const path = await file(`save-${n}.txt`, "start")
    const one = await openEditor(await edge.browser.newContext(WIDE), edge.at, path)
    Object.assign(drop, { op: "files.save", left: 1 })
    await one.type(" one")
    edge.check("the save is on disk", await until(async () => (await utf8(path)) === "start one"), await utf8(path))
    edge.check("and its answer was dropped", await until(() => drop.lost === 1))
    say(`right after: "${await note(one.page)}"`)
    await one.type(" two")
    await Bun.sleep(30_000)
    say(`30 s after typing " two": note "${await note(one.page)}", disk "${await utf8(path)}"`)
    edge.check("text typed later is saved without a reload", (await utf8(path)) === "start one two", await utf8(path))
    edge.check("it does not say Saved while it is not", !((await note(one.page)).includes("Saved") && (await utf8(path)) !== "start one two"))
    const back = await again(edge, one.page, path, say)
    edge.check("all text is there after opening again", back.text === "start one two", back.text)
    edge.check("no false conflict", !back.conflict)
    edge.check("and on disk once", back.disk === "start one two", back.disk)
  }),
  ...rounds("save answer, then an agent writes", async (edge, file, n, say) => {
    const path = await file(`agent-${n}.txt`, "start")
    const one = await openEditor(await edge.browser.newContext(WIDE), edge.at, path)
    Object.assign(drop, { op: "files.save", left: 1 })
    await one.type(" one")
    await until(async () => (await utf8(path)) === "start one")
    await until(() => drop.lost === 1)
    await writeFile(path, "agent: start one")
    await one.type(" two")
    await Bun.sleep(20_000)
    say(`20 s later: note "${await note(one.page)}", conflict ${await one.conflict(0)}, disk "${await utf8(path)}"`)
    edge.check("the page tells of the change without a reload", await one.conflict(0))
    edge.check("the agent's text is still on disk", (await utf8(path)) === "agent: start one", await utf8(path))
    const back = await again(edge, one.page, path, say)
    edge.check("the agent's text is on disk after opening again", back.disk === "agent: start one", back.disk)
    edge.check("the typed text is kept", back.text.includes("two"), back.text)
    edge.check("and it asks", back.conflict)
  }),
  ...rounds("disk change answer", async (edge, file, n, say) => {
    const path = await file(`change-${n}.txt`, "start")
    const one = await openEditor(await edge.browser.newContext(WIDE), edge.at, path)
    Object.assign(drop, { op: "files.text", left: 1 })
    edge.check("the answer to a look at the disk was dropped", await until(() => drop.lost === 1))
    await writeFile(path, "agent: start")
    await Bun.sleep(10_000)
    say(`10 s after the agent wrote: editor "${await one.text()}", conflict ${await one.conflict(0)}`)
    edge.check("the page shows the change without a reload", (await one.text()) === "agent: start", await one.text())
    await one.type(" typed")
    await Bun.sleep(8000)
    const [disk, text, conflict] = [await utf8(path), await one.text(), await one.conflict(0)]
    say(`8 s after typing: note "${await note(one.page)}", conflict ${conflict}, editor "${text}", disk "${disk}"`)
    edge.check("the agent's text is still on disk", (disk ?? "").startsWith("agent: start"), disk)
    edge.check("the typed text is in the editor", text.includes("typed"), text)
    edge.check("and it was joined or asked about", disk === "agent: start typed" || conflict, { disk, conflict })
  }),
  ...rounds("one part of a 10 MB save", async (edge, file, n, say) => {
    const before = LINE.repeat(Math.floor((10 * 1024 * 1024) / LINE.length))
    const path = await file(`part-${n}.txt`, before)
    const one = await openEditor(await edge.browser.newContext(WIDE), edge.at, path)
    Object.assign(drop, { op: "files.save", left: 1, more: true })
    await one.type("one")
    edge.check("the answer to a part was dropped", await until(() => drop.lost === 1, 20_000))
    await one.type(" two")
    await Bun.sleep(30_000)
    const size = ((await utf8(path)) ?? "").length - before.length
    say(`30 s later: note "${await note(one.page)}", disk is ${size} letters longer`)
    edge.check("it is saved without a reload", size === 7, size)
    const context = one.page.context()
    await one.page.close()
    drop.left = 0
    const next = await openEditor(context, edge.at, path)
    await Bun.sleep(5000)
    const shown = await next.page.evaluate(() => {
      const content = document.querySelector("[data-text-editor] .cm-content") as unknown as Record<string, { root?: { view?: { state: { doc: { length: number; toString(): string } } } } } | undefined>
      const doc = content?.cmTile?.root?.view?.state.doc
      return doc ? { chars: doc.length, start: doc.toString().slice(0, 12), end: doc.toString().slice(-12) } : null
    })
    say(`opened again, in the editor: ${JSON.stringify(shown)}, the file alone has ${before.length} chars; note "${await note(next.page)}"`)
    edge.check("the typed text is in the editor after opening again", shown !== null && shown.chars === before.length + 7, shown)
    const saved = await until(async () => (await utf8(path)) === `${before}one two`, 40_000)
    say(`opened again: conflict ${await next.conflict(0)}, whole on disk ${saved}`)
    edge.check("all text is saved after opening again", saved)
    edge.check("no false conflict", !(await next.conflict(0)))
  }),
]

export const DROPPED = ALL.filter(([name]) => name.includes(process.argv[3] ?? ""))
