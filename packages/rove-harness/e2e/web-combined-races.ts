import { appendFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { attempt, besideDiff, look, panel, quick, ready, said } from "./combined/open.ts"
import { SAMPLES, type Sample, put, putAll } from "./combined/samples.ts"
import { PHONE, WIDE, check, home, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

interface Asked {
  readonly op: string
  readonly path: string
  readonly at: number
}

let work = ""
const CODE: Sample = {
  name: "code.ts",
  ready: "[data-diff-scroll]",
  body: (n) => `export const about = "Edition ${n}."\n`,
  shows: async (page, n) => (await panel(page).first().innerText()).includes(`Edition ${n}.`),
}
const ALL = [...SAMPLES, CODE]

async function wire(context: BrowserContext, far?: string) {
  const asked: Asked[] = []
  const held: (() => void)[] = []
  const state = { holding: false }
  await context.routeWebSocket(/\/ws(?:\?|$)/, (socket) => {
    const server = socket.connectToServer()
    socket.onMessage((raw) => {
      const { op, args } = JSON.parse(String(raw)) as { op?: string; args?: { path?: string; length?: number } }
      const looks = op === "file.part" && args?.length === 1
      if (op) asked.push({ op: looks ? "look" : op, path: args?.path ?? "", at: Date.now() })
      if (looks && state.holding) held.push(() => server.send(raw))
      else server.send(raw)
    })
    server.onMessage((raw) => {
      if (!far || String(raw).startsWith("~")) return socket.send(raw)
      const text = String(raw)
      const frame = JSON.parse(text, (_, value) => (value?.id === far && value.repo ? { ...value, workspaceOn: "deck" } : value))
      socket.send(JSON.stringify(frame))
    })
  })
  const release = () => {
    state.holding = false
    for (const send of held.splice(0)) send()
  }
  return { asked, held, state, release }
}

async function show(page: Page, phone: boolean, sample: Sample): Promise<void> {
  await quick(page, phone, `mix/${sample.name}`)
  await page.waitForTimeout(300)
  const source = await panel(page).locator("[data-diff-scroll]").filter({ visible: true }).count()
  if (source && sample !== CODE) await look(page, phone, "Preview")
  await ready(page, sample.ready)
}

const first = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const on = phone ? "phone" : "desktop"
  const { held, state, release } = await wire(context)
  const page = await visit(context, A, phone)
  let n = 100
  for (const sample of ALL)
    await attempt(page, `${on}: ${sample.name} changed between its text and its first look`, async () => {
      await put(work, sample, ++n)
      state.holding = true
      await show(page, phone, sample)
      check(`${on}: ${sample.name} is read before the first look`, (await until(() => sample.shows(page, n))) && (await until(async () => held.length > 0)))
      await put(work, sample, ++n)
      release()
      check(`${on}: ${sample.name} does not stay old after a change before the first look`, await until(() => sample.shows(page, n), 15_000), await said(page))
    })
  const [notes, tree] = ["notes.md", "tree.json"].map((name) => SAMPLES.find((one) => one.name === name) as Sample)
  const fresh = { ...(notes as Sample), name: "again.md" }
  await attempt(page, `${on}: a file opened again within five seconds`, async () => {
    await put(work, fresh, ++n)
    state.holding = true
    await show(page, phone, fresh)
    check(`${on}: again.md is read before the first look`, await until(() => fresh.shows(page, n)), await said(page))
    const read = Date.now()
    await quick(page, phone, `mix/${tree?.name}`)
    await put(work, fresh, ++n)
    release()
    await quick(page, phone, `mix/${fresh.name}`)
    check(`${on}: again.md is opened again within five seconds`, Date.now() - read < 5_000, Date.now() - read)
    check(`${on}: a file opened again within five seconds is not old`, await until(() => fresh.shows(page, n), 15_000), await said(page))
  })
}

async function both(context: BrowserContext, A: string): Promise<void> {
  const { held, state, release } = await wire(context)
  const rows = SAMPLES.find((one) => one.name === "rows.csv") as Sample
  await put(work, rows, 300)
  state.holding = true
  const { page, inDiff } = await besideDiff(context, A)
  check("the first of two views shows the file", (await until(() => inDiff(300))) && (await until(async () => held.length > 0)))
  await put(work, rows, 301)
  await show(page, false, rows)
  check("a second view opened later shows the new text", await until(() => rows.shows(page, 301)), await said(page))
  release()
  check("and the first view does not stay old", await until(() => inDiff(301), 15_000))
}

async function recording(context: BrowserContext, A: string): Promise<void> {
  const { asked } = await wire(context)
  const page = await visit(context, A)
  const at = join(work, "mix/growing.mp4")
  await writeFile(at, Buffer.alloc(2_000_000, "not finished"))
  await quick(page, false, "mix/growing.mp4")
  const from = Date.now()
  while (Date.now() - from < 25_000) {
    await appendFile(at, "more")
    await Bun.sleep(2)
  }
  const opened = asked.filter((one) => one.op === "media.open" && one.at >= from).length
  check(`a recording still being written is not loaded in a loop (${opened} times in 25 s)`, opened >= 2 && opened <= 7, opened)
  check("and it says it cannot be played yet", await until(async () => (await said(page)).includes("can’t play")), await said(page))
}

async function far(context: BrowserContext, A: string): Promise<void> {
  const { asked } = await wire(context, A)
  const page = await visit(context, A)
  const sample = SAMPLES.find((one) => one.name === "notes.md") as Sample
  await put(work, sample, 200)
  await show(page, false, sample)
  await until(() => sample.shows(page, 200))
  const from = Date.now()
  await page.waitForTimeout(25_000)
  const looks = asked.filter((one) => one.op === "look" && one.path === "mix/notes.md" && one.at >= from)
  check(`a file on another computer is looked at every 10 seconds (${looks.length} in 25 s)`, looks.length >= 2 && looks.length <= 3, looks.length)
  await put(work, sample, 201)
  check("and still follows a change", await until(() => sample.shows(page, 201), 15_000), await said(page))
}

await walk(
  [
    ["first-desktop", WIDE, first(false)],
    ["first-phone", PHONE, first(true)],
    ["both", WIDE, both],
    ["recording", WIDE, recording],
    ["far", WIDE, far],
  ],
  {
    prepare: async (_, A) => {
      work = await worktree(home, A)
      await putAll(work)
      await put(work, CODE, 1)
    },
  },
)
