import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { killedOnPurpose, pageProcesses } from "./crash/why-stuck.ts"
import { ENGINE, conflict, end, hand, has, words } from "./cross/page.ts"
import { PHONE, WIDE, check, dir, editor, home, mode, open, rich, shoot, until, visit, walk } from "./docs/stand.ts"
import { toLineEnd } from "./line-end.ts"
import { worktree } from "./tour/seed.ts"

const TYPE_MS = 12_000
const KEY_MS = 80
const KEPT_WITHIN_MS = 2000
const HANDED_IN_MS = 400
const LONG_KEPT_WITHIN_MS = 3500
const LETTERS = "abcdefghijklmnopqrstuvwxyz"
let work = ""

interface Typed {
  readonly must: string
  readonly all: string
}

async function crashWhile(page: Page, press: (n: number) => Promise<string>, within = KEPT_WITHIN_MS): Promise<Typed> {
  const typed: { text: string; at: number }[] = []
  let dead = 0
  const crashed = new Promise<void>((done) => page.once("crash", () => done()))
  const typing = (async () => {
    for (let n = 0; !dead; n++) {
      const at = Date.now()
      const text = await press(n)
      typed.push({ text, at: Math.max(at, Date.now()) })
      await Bun.sleep(KEY_MS)
    }
  })().catch(() => {})
  await Bun.sleep(TYPE_MS)
  const pages = pageProcesses()
  killedOnPurpose(page)
  dead = Date.now()
  for (const pid of pages) process.kill(pid, "SIGKILL")
  await Promise.race([crashed, Bun.sleep(10_000).then(() => Promise.reject(new Error(`the page did not die, killed ${pages.length}`)))])
  await Promise.race([typing, Bun.sleep(1000)])
  const wordsOf = (some: typeof typed) => some.map(({ text }) => text).join("")
  return { must: wordsOf(typed.filter(({ at }) => dead - at > within)), all: wordsOf(typed.filter(({ at }) => at <= dead)) }
}

const letters = (page: Page) => async (n: number) => {
  const letter = LETTERS[n % LETTERS.length] as string
  await page.keyboard.type(letter)
  return letter
}

function verdict(what: string, { must, all }: Typed, now: string, within = KEPT_WITHIN_MS): void {
  let kept = all.length
  while (kept > 0 && !now.includes(all.slice(0, kept))) kept--
  console.log(`· ${ENGINE}, ${what}: typed ${all.length}, older than ${within / 1000} s ${must.length}, there again ${kept}, lost ${all.length - kept}`)
  check(`${what}: enough was typed`, must.length > 40, must.length)
  check(`${what}: every letter older than ${within / 1000} seconds is there again`, kept >= must.length, now.slice(-200))
}

async function saved(what: string, path: string, theirs: string | null, now: () => Promise<string>): Promise<void> {
  const onDisk = () => readFile(path, "utf8")
  if (theirs !== null) {
    await Bun.sleep(3000)
    check(`${what}: the agent's version on disk is not replaced`, (await onDisk()) === theirs, (await onDisk()).slice(-200))
    return
  }
  const shown = async () => (await now()).match(/v60 = 60\s*([a-z]*)/)?.[1] ?? ""
  const there = await until(async () => (await shown()) !== "" && (await onDisk()).endsWith(`\n${await shown()}`), 8000)
  check(`${what}: the text is on disk without another edit`, there, (await onDisk()).slice(-200))
}

const LINES = Array.from({ length: 60 }, (_, i) => `export const v${i + 1} = ${i + 1}`).join("\n")

const file = (phone: boolean, agent: boolean) => async (context: BrowserContext, task: string) => {
  const what = `${phone ? "phone" : "desktop"}, file${agent ? " an agent changed" : ""}`
  const name = `typed-${phone ? "phone" : "wide"}-${agent ? "agent" : "alone"}.ts`
  const { quick, mode: view } = hand(phone)
  await writeFile(join(work, name), LINES)
  const edit = async () => {
    const page = await visit(context, task, phone)
    await quick(page, name)
    await view(page, "Edit")
    await has(page, "v60 = 60")
    return page
  }
  const page = await edit()
  await end(page)
  await page.keyboard.type("\n")
  if (agent) {
    await writeFile(join(work, name), `// agent\n${LINES}`)
    await conflict(page).first().waitFor()
  }
  const typed = await crashWhile(page, letters(page))
  const back = await edit()
  await has(back, typed.must, 5000)
  await shoot(back, `crash-${ENGINE}-${name}`)
  verdict(what, typed, await words(back))
  await saved(what, join(work, name), agent ? `// agent\n${LINES}` : null, () => words(back))
}

const longFile = async (context: BrowserContext, task: string) => {
  const what = "file of 3 million characters"
  const rest = "one more line of 城市 and other words\n".repeat(80_000)
  await writeFile(join(work, "typed-long.txt"), `first\n${rest}`)
  const { quick, mode: view } = hand(false)
  const edit = async () => {
    const page = await visit(context, task, false)
    await quick(page, "typed-long.txt")
    await view(page, "Edit")
    await has(page, "first", 30_000)
    return page
  }
  const page = await edit()
  await editor(page).getByText("first", { exact: true }).click()
  await page.keyboard.press("End")
  const typed = await crashWhile(page, letters(page), LONG_KEPT_WITHIN_MS)
  const back = await edit()
  await has(back, typed.must, 10_000)
  verdict(what, typed, (await words(back)).slice(0, 2000), LONG_KEPT_WITHIN_MS)
  const shown = async () => (await words(back)).split("\n")[0] ?? ""
  const there = await until(async () => (await readFile(join(work, "typed-long.txt"), "utf8")) === `${await shown()}\n${rest}`, 20_000)
  check(`${what}: the text is on disk without another edit`, there && (await shown()).includes(typed.must), await shown())
}

const TEXT = "# Plan\n\nFirst words.\n"
const AGENT = "Plan of the agent"
const ANSWERED_WITHIN_MS = 20_000

function hearDocument(context: BrowserContext): string[] {
  const said: string[] = []
  const asked = new Map<unknown, string>()
  const parsed = (data: string | Buffer): Record<string, unknown> => {
    try {
      return JSON.parse(String(data))
    } catch {
      return {}
    }
  }
  const say = (what: string) => void said.push(`${new Date().toISOString().slice(17, 23)} ${what}`)
  context.on("page", (page) =>
    page.on("websocket", (socket) => {
      say("connected")
      socket.on("close", () => say("connection closed"))
      socket.on("framesent", ({ payload }) => {
        const { id, op } = parsed(payload)
        if (op !== "doc.read" && op !== "doc.write") return
        asked.set(id, `${op} ${id}`)
        say(`${op} ${id} asked`)
      })
      socket.on("framereceived", ({ payload }) => {
        const got = parsed(payload)
        const what = asked.get(got.id)
        if (what && asked.delete(got.id)) say(`${what} answered ${JSON.stringify(got.result ?? got.error).slice(0, 90)}`)
      })
    }),
  )
  return said
}

async function bothKept(name: string, wanted: readonly string[], shown: string, said: readonly string[]): Promise<void> {
  const disk = await readFile(join(dir, name), "utf8")
  console.log(`· ${ENGINE}, ${name}: no conflict; on disk ${JSON.stringify(disk)}, in the editor ${JSON.stringify(shown)}`)
  const lost = wanted.flatMap((text) => [...(disk.includes(text) ? [] : [`"${text}" on disk`]), ...(shown.includes(text) ? [] : [`"${text}" in the editor`])])
  if (lost.length) console.log(said.slice(-24).map((one) => `  ${one}`).join("\n"))
  if (lost.length) throw new Error(`no conflict was shown and text is gone: ${lost.join(", ")}`)
}

const formatted = (name: string, press: (page: Page) => Promise<(n: number) => Promise<string>>) => async (context: BrowserContext, task: string) => {
  await writeFile(join(dir, name), TEXT)
  const said = hearDocument(context)
  const edit = async () => {
    const page = await visit(context, task, false, false)
    await open(page, name)
    await mode(page, "Edit")
    await rich(page).getByText("First words.").waitFor()
    return page
  }
  const page = await edit()
  await rich(page).getByText("First words.").click()
  await toLineEnd(page)
  await page.keyboard.type(" ")
  const theirs = TEXT.replace("Plan", AGENT)
  let met = false
  for (let i = 0; i < 5 && !met; i++) {
    const mine = `x${i}`
    await page.keyboard.type(mine)
    await Bun.sleep(i ? HANDED_IN_MS : 0)
    const wasSaved = (await readFile(join(dir, name), "utf8")).includes(mine)
    await writeFile(join(dir, name), theirs)
    const asked = async () => (await conflict(page).count()) > 0
    const joined = async () => {
      const [disk, shown] = [await readFile(join(dir, name), "utf8"), await rich(page).innerText()]
      return [disk, shown].every((text) => text.includes(AGENT) && text.includes(mine) !== wasSaved)
    }
    await until(async () => (await asked()) || (await joined()), ANSWERED_WITHIN_MS)
    met = await asked()
    if (!met) await bothKept(name, wasSaved ? [AGENT] : [AGENT, mine], await rich(page).innerText(), said)
  }
  if (!met) await conflict(page).first().waitFor()
  const typed = await crashWhile(page, await press(page))
  const back = await edit()
  const now = () => rich(back).innerText()
  await until(async () => (await now()).includes(typed.must), 5000)
  await shoot(back, `crash-${ENGINE}-${name}`)
  verdict(name, typed, await now())
  await saved(name, join(dir, name), theirs, now)
}

const inputMethod = async (page: Page) => {
  const line = await page.context().newCDPSession(page)
  return async (n: number) => {
    const word = ["你好", "世界", "今天", "写字"][n % 4] as string
    for (const text of ["n", "ni", "nih"]) {
      await line.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length })
      await Bun.sleep(40)
    }
    await line.send("Input.insertText", { text: word })
    return word
  }
}

await walk(
  [
    ["file", WIDE, file(false, false)],
    ["file-agent", WIDE, file(false, true)],
    ["file-phone", PHONE, file(true, true)],
    ["file-long", WIDE, longFile],
    ["formatted", WIDE, formatted("typed.md", async (page) => letters(page))],
    ...(ENGINE === "chromium" ? [["input-method", WIDE, formatted("typed-chinese.md", inputMethod)] as const] : []),
  ],
  {
    prepare: async (_, A) => {
      work = await worktree(home, A)
    },
  },
)
