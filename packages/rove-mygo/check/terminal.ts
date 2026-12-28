import { existsSync, readFileSync } from "node:fs"
import { type App, launch, sleep, until } from "./app.ts"
import type { Backend } from "./backend.ts"
import { reveal, row } from "./probe.ts"
import type { Report } from "./report.ts"

const SESSION = "Upgrade React to 19"
const MIDDLE = [900, 400] as const
const SCREEN = "globalThis.__terminal?.snapshot() ?? ''"
const plain = (text: string) => text.replace(/\x1b\[[\d:;?<>=]*[A-Za-z]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")

export async function checkTerminal(report: Report, backend: Backend) {
  const app = await launch({ ROVE_MYGO_URL: backend.url })
  try {
    await walk(app, report, backend.root)
  } finally {
    await app.close()
  }
}

async function walk(app: App, report: Report, root: string) {
  const file = (name: string) => `${root}/${name}`
  const enter = async (text: string) => {
    await app.input({ type: "text", text })
    await app.press("Enter")
  }
  const shows = (text: string) =>
    until(text, async () => plain(await app.ev(SCREEN)).includes(text), 8000).then(
      () => true,
      () => false,
    )
  const wrote = (name: string, content: string, limit = 8000) =>
    until(name, () => existsSync(file(name)) && readFileSync(file(name), "utf8").includes(content), limit).then(
      () => true,
      () => false,
    )
  await until(SESSION, () => app.ev(reveal(SESSION)))
  await sleep(300)
  await app.click(...((await until(SESSION, () => app.ev(row(SESSION)))) as [number, number]))
  await until("the terminal", () => app.ev("!!globalThis.__terminal?.sized"))
  await sleep(500)
  await app.click(...MIDDLE)
  await app.press("Escape")
  await enter(":q!")
  await app.press("Ctrl+C")
  for (let tries = 0, ready = false; !ready; tries++) {
    if (tries === 10) throw new Error("the shell never answered")
    await enter(`echo ready > ${file("ready")}`)
    ready = await wrote("ready", "ready", 2000)
  }
  await enter("clear")

  await enter(`echo out-$((6*7)) 中文; echo typed > ${file("typed")}`)
  report.add(
    "terminal: a command runs and its output shows",
    (await wrote("typed", "typed")) && (await shows("out-42 中文")),
  )

  await app.input({ type: "text", text: "sleep 60" })
  await app.press("Enter")
  await sleep(300)
  await app.press("Ctrl+C")
  await enter(`echo freed > ${file("freed")}`)
  report.add("terminal: Ctrl+C stops a command", await wrote("freed", "freed"))

  await enter(`echo first > ${file("one")}`)
  await wrote("one", "first")
  await app.press("Up")
  for (const _ of "one") await app.press("Backspace")
  await enter("two")
  report.add("terminal: history and Backspace", await wrote("two", "first"))

  await enter("vim -u NONE -N")
  await until("vim", async () => /~\s*~\s*~/.test(plain(await app.ev(SCREEN))), 8000)
  await app.input({ type: "text", text: "i" })
  await app.input({ type: "text", text: "vim line" })
  await app.press("Escape")
  await enter(`:wq! ${file("vim")}`)
  report.add("terminal: vim edits and saves", await wrote("vim", "vim line"))
  await until("vim to leave", async () => !plain(await app.ev(SCREEN)).includes("vim line"), 8000)

  await enter("seq 1 500")
  const at = () => app.ev("globalThis.__terminal.view[0]")
  const still = async () => {
    for (let last = -1, calm = 0, tries = 0; ; tries++) {
      await sleep(150)
      const now = await at()
      calm = now === last ? calm + 1 : 0
      if (calm === 4 || tries === 40) return now
      last = now
    }
  }
  await until("scrollback", async () => (await at()) > 400)
  const bottom = await still()
  await app.input({ type: "wheel", x: MIDDLE[0], y: MIDDLE[1], dx: 0, dy: -400, precise: true })
  const up = await still()
  await app.input({ type: "wheel", x: MIDDLE[0], y: MIDDLE[1], dx: 0, dy: 9000, precise: true })
  const back = await still()
  report.add(
    "terminal: the wheel scrolls back and returns",
    up < bottom && back === bottom,
    `${bottom} → ${up}`,
  )
}
