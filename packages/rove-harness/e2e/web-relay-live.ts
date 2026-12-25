import { hidden, hide, hideLink } from "./live/hide.ts"
import { createHash, randomUUID } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { type AwayHome, type Chat, say, seedAway } from "./away/fixture.ts"
import { chatShows, send, typedCount, until } from "./away/harness.ts"
import { stopRecorded } from "./away/homes.ts"
import { type Look, pick, seen, visit } from "./previews/look.ts"
import { done, plan } from "./steps.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: {
    relay: { type: "string", default: "https://relay.sma1lboy.me" },
    engine: { type: "string", default: "all" },
    out: { type: "string", default: join(REPO, ".scratch", "relay-live") },
  },
})
const relay = new URL(flags.relay as string).origin
const out = resolve(flags.out as string)
mkdirSync(out, { recursive: true })
const LIMIT_MS = 5 * 60_000
const STEP_MS = 40_000
const PER_BROWSER = 13
const RUNS = [
  { engine: chromium, name: "chromium desktop", phone: false, title: "Page the audit log" },
  { engine: webkit, name: "webkit phone", phone: true, title: "Tidy the README" },
].filter((run) => flags.engine === "all" || run.engine.name() === flags.engine)
if (RUNS.length === 0) throw new Error(`no browser called ${flags.engine}`)

const began = Date.now()
const failures: string[] = []
let now = "starting"
class Stop extends Error {}

const root = realpathSync(mkdtempSync(join(tmpdir(), "rove-relay-live-")))
const secretText = `only-on-this-computer-${randomUUID()}`
const secretFile = join(root, "secret.txt")
let away: AwayHome | null = null
let bridge: Bridge | null = null
let port = 0
let ownerToken = ""

async function step(page: Page | null, what: string, run: () => Promise<unknown>): Promise<void> {
  now = what
  const t0 = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, no) => {
    timer = setTimeout(() => no(new Error(`no answer within ${STEP_MS / 1000} s`)), STEP_MS)
  })
  try {
    await Promise.race([run(), late])
    done()
    console.log(`ok   ${what} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
  } catch (err) {
    const why = err instanceof Error ? err.message.split("\n").slice(0, 3).join(" ") : String(err)
    failures.push(what)
    console.log(`FAIL ${what}: ${why}`)
    if (page) {
      const alive = await Promise.race([page.evaluate(() => true).catch(() => false), Bun.sleep(5000).then(() => null)])
      console.log(`info the page ${alive === null ? "does not respond: it hangs" : alive ? "still responds" : "is gone"}`)
    }
    await page?.screenshot({ path: join(out, `${what.replace(/\W+/g, "-")}.png`), timeout: 5000 }).catch(() => {})
    throw new Stop(what)
  } finally {
    clearTimeout(timer)
  }
}

function must(ok: boolean, why: string): void {
  if (!ok) throw new Error(why)
}

async function part(run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (err) {
    if (err instanceof Stop) return
    failures.push(`after: ${now}`)
    console.log(`FAIL after "${now}": ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function atComputer<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { Authorization: `Bearer ${ownerToken}` } } as never)
  const reply = new Promise<T>((yes, no) => {
    const timer = setTimeout(() => no(new Error(`${op}: the computer did not answer`)), 20_000)
    socket.onerror = () => no(new Error(`${op}: the computer refused the connection`))
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, op, args }))
    socket.onmessage = ({ data }) => {
      const said = JSON.parse(String(data))
      if (said.id !== 1) return
      clearTimeout(timer)
      if (said.ok) yes(said.result)
      else no(new Error(`${op}: ${said.error?.code} ${said.error?.message}`))
    }
  })
  return reply.finally(() => socket.close())
}

interface Answer {
  readonly ok: boolean
  readonly code: string | null
  readonly text: string
}

const overRelay = (page: Page, op: string, args: Record<string, unknown>): Promise<Answer> =>
  page.evaluate(
    ([op, args]) =>
      new Promise<Answer>((yes, no) => {
        const given = Reflect.get(window, "__roveRelay") as { WebSocket: new (url: string, protocols: string[]) => WebSocket }
        const token = localStorage.getItem("rove.bridge.token")
        const socket = new given.WebSocket("http://relay/ws", ["rove.v1", `rove.bearer.${token}`])
        const timer = setTimeout(() => no(new Error(`${op}: no reply over the relay`)), 20_000)
        socket.onopen = () => {
          socket.send(JSON.stringify({ id: 1, op: "hello", args: {} }))
          socket.send(JSON.stringify({ id: 2, op, args }))
        }
        socket.onmessage = ({ data }) => {
          const said = JSON.parse(String(data))
          if (said.id !== 2) return
          clearTimeout(timer)
          socket.close()
          yes({ ok: said.ok === true, code: said.error?.code ?? null, text: JSON.stringify(said.result ?? null) })
        }
      }),
    [op, args] as const,
  )

const holdsSecret = (text: string) => text.includes(secretText) || text.includes(Buffer.from(secretText).toString("base64"))

async function pairing(name: string, page: Page, task: string): Promise<void> {
  let code = ""
  await step(page, `${name}: 1 pairing: the relay's page asks for a code`, async () => {
    must(new URL(page.url()).origin === relay, "the page is not the relay's")
    await page.locator("#relay-code").waitFor()
  })
  await step(page, `${name}: 2 pairing: the computer gives a code, and it is typed in`, async () => {
    const made = await atComputer<{ code: string; link: string }>("phone.pair")
    code = made.code
    hide(code, `${code.slice(0, 4)}-${code.slice(4)}`)
    hideLink(made.link)
    await page.locator("#relay-code").fill(code)
    await page.locator("#relay-pair-go").click()
    await page.locator("#relay-verify").waitFor()
  })
  await step(page, `${name}: 3 pairing: both sides show the same digits, and the computer allows it`, async () => {
    const shown = ((await page.locator("#relay-verify").textContent()) ?? "").replace(/\s/g, "")
    let request: { id: string; verify: string } | undefined
    await until(async () => {
      const { pending } = await atComputer<{ pending: { id: string; verify: string }[] }>("pairing.pending")
      request = pending.find((one) => one.verify === shown)
      return request !== undefined
    })
    if (!request) throw new Error("no request with those digits on the computer")
    await atComputer("pairing.decide", { id: request.id, allow: true })
  })
  await step(page, `${name}: 4 pairing: the list of sessions arrives over the relay`, async () => {
    await page.locator(`[data-row="${task}"]`).filter({ visible: true }).first().waitFor({ timeout: STEP_MS })
    hide(await page.evaluate(() => localStorage.getItem("rove.bridge.token")))
  })
}

async function another(page: Page): Promise<Page> {
  const next = await page.context().newPage()
  next.setDefaultTimeout(20_000)
  return next
}

async function openChat(look: Look, page: Page, chat: Chat): Promise<void> {
  await pick(look, page, chat.taskId)
  const shown = page.locator('[data-tp-part="transcript"]').filter({ visible: true }).first()
  if (!(await seen(() => shown.waitFor({ timeout: 5000 }))))
    await page.locator("button:has(svg.tabler-icon-message-circle)").filter({ visible: true }).first().click()
  await chatShows(page, `First answer in ${chat.title}`)
}

async function talking(name: string, look: Look, page: Page, chat: Chat): Promise<void> {
  const words = `Hello over the relay from ${name}`
  await step(page, `${name}: 5 session: it opens with what was said before`, async () => {
    await openChat(look, page, chat)
  })
  await step(page, `${name}: 6 session: a message reaches the engine once`, async () => {
    await send(page, words)
    must(await until(async () => (await typedCount(chat, words)) > 0), "the engine never got it")
    await Bun.sleep(1000)
    must((await typedCount(chat, words)) === 1, "the engine got it more than once")
  })
  await step(page, `${name}: 7 session: the reply shows in the page`, async () => {
    await say(chat, "assistant", `Reply to ${name}`)
    await chatShows(page, `Reply to ${name}`)
  })
}

async function recording(name: string, look: Look, page: Page, chat: Chat): Promise<void> {
  const chatBox = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
  const load = chatBox.locator('[data-media="tap"] button', { hasText: "Load and play" })
  await step(page, `${name}: 8 recording: a page of its own offers it in the chat`, async () => {
    mkdirSync(join(chat.cwd, "out"), { recursive: true })
    const clip = join(chat.cwd, "out", "clip.webm")
    copyFileSync(join(import.meta.dirname, "fixtures/clip.webm"), clip)
    await say(chat, "assistant", `Here is the recording: [clip.webm](${clip})`)
    await page.goto(look.url)
    await openChat(look, page, chat)
    await load.waitFor()
  })
  await step(page, `${name}: 9 recording: it is downloaded over the relay and plays`, async () => {
    await load.click()
    const video = chatBox.locator('[data-media="ready"] video')
    await video.waitFor()
    const saw = await video.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true
      await el.play()
      const from = el.currentTime
      for (let i = 0; i < 150 && el.currentTime < from + 0.5; i++) await new Promise((next) => setTimeout(next, 100))
      const seen = { long: el.duration, moved: el.currentTime - from, wide: el.videoWidth }
      el.pause()
      return seen
    })
    must(saw.long > 11 && saw.moved >= 0.5 && saw.wide > 0, `it did not play: ${JSON.stringify(saw)}`)
  })
}

async function visiting(name: string, look: Look, owner: Page, chat: Chat): Promise<void> {
  const file = { taskId: chat.taskId, path: secretFile }
  await step(owner, `${name}: 10 guest: the owner's page can read the test file, so the check means something`, async () => {
    await owner.goto(look.url)
    await owner.locator(`[data-row="${chat.taskId}"]`).filter({ visible: true }).first().waitFor()
    const own = await overRelay(owner, "file.part", file)
    must(own.ok && holdsSecret(own.text), `the owner did not get it: ${own.code}`)
  })
  let guest: Page | null = null
  await step(owner, `${name}: 11 guest: the link opens the shared conversation`, async () => {
    const { link } = await atComputer<{ link: string }>("guest.share", { taskId: chat.taskId })
    hideLink(link)
    must(new URL(link).origin === relay, "the guest link does not go through this relay")
    guest = (await visit({ ...look, url: link }, "chat")).page
    await guest.getByRole("heading", { name: chat.title }).waitFor()
    await chatShows(guest, `First answer in ${chat.title}`)
  })
  await step(guest, `${name}: 12 guest: every way to a file on the computer is refused`, async () => {
    const page = guest as unknown as Page
    const hello = await overRelay(page, "output.read", {})
    must(hello.ok, `what a guest may ask did not work either: ${hello.code}`)
    const tries: [string, Record<string, unknown>][] = [
      ["file.read", file],
      ["file.part", file],
      ["media.open", file],
      ["files.list", { taskId: chat.taskId }],
      ["files.browse", { taskId: chat.taskId, dir: root }],
      ["api.invoke", { verb: "worktree-file-part", params: { "task-id": chat.taskId, path: secretFile } }],
    ]
    for (const [op, args] of tries) {
      const got = await overRelay(page, op, args)
      must(!got.ok && got.code === "FORBIDDEN" && !holdsSecret(got.text), `${op} answered ${got.ok ? "ok" : got.code}`)
    }
  })
}

async function walk(browser: Browser, { name, phone, title }: (typeof RUNS)[number], home: AwayHome): Promise<void> {
  const chat = home.chats.get(title) as Chat
  const look: Look = { browser, name, phone, url: `${relay}/`, task: chat.taskId, dir: chat.cwd, long: "" }
  const { page } = await visit(look, "chat")
  const sockets: string[] = []
  page.on("crash", () => console.log(`info ${name}: the page crashed, during: ${now}`))
  page.on("pageerror", (err) => console.log(`info ${name}: page error: ${err.message.slice(0, 300)}`))
  const answered: string[] = []
  const blocked = new Set<string>()
  page.on("response", (res) => /^https?:/.test(res.url()) && answered.push(new URL(res.url()).host))
  page.on("requestfailed", (req) => /^https?:/.test(req.url()) && blocked.add(`${new URL(req.url()).host} (${req.failure()?.errorText})`))
  page.on("websocket", (ws) => sockets.push(new URL(ws.url()).host))
  await pairing(name, page, chat.taskId)
  await part(() => talking(name, look, page, chat))
  await part(async () => recording(name, look, await another(page), chat))
  await part(async () => visiting(name, look, await another(page), chat))
  await part(() =>
    step(page, `${name}: 13 the page talked to the relay only`, async () => {
      if (blocked.size) console.log(`info asked for but never loaded: ${[...blocked].join(", ")}`)
      const others = [...new Set([...answered, ...sockets])].filter((host) => host !== new URL(relay).host)
      must(sockets.length > 0 && answered.length > 0 && others.length === 0, `sockets: ${sockets.length}, answers: ${answered.length}, other hosts: ${others.join(", ")}`)
    }),
  )
}

async function clean(): Promise<void> {
  if (bridge) await stopBridge(bridge)
  if (away && !(await stopRecorded(away.home))) failures.push("stopping what this walk started")
  rmSync(root, { recursive: true, force: true, maxRetries: 3 })
}

plan(1 + RUNS.length * PER_BROWSER)
const limit = setTimeout(async () => {
  console.log(`FAIL stopped after ${LIMIT_MS / 1000} s, during: ${now}`)
  await Promise.race([clean(), Bun.sleep(30_000)]).catch((err) => console.log(String(err)))
  process.exit(1)
}, LIMIT_MS)

await part(async () => {
  const live = await (await fetch(`${relay}/`, { signal: AbortSignal.timeout(20_000) })).text()
  const sha = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12)
  const built = join(REPO, "packages/rove-web/dist/relay/index.html")
  console.log(`info ${relay} serves page ${sha(live)}, this checkout builds ${existsSync(built) ? sha(readFileSync(built, "utf8")) : "nothing yet"}`)
  now = "making the throwaway home"
  writeFileSync(secretFile, secretText)
  const roveDir = join(REPO, "packages/rove")
  away = await seedAway(root, roveDir, JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version)
  console.log(`info throwaway home ready after ${((Date.now() - began) / 1000).toFixed(1)} s`)
  await step(null, "0 the computer connects to the relay", async () => {
    port = await freePort()
    bridge = await startBridge((away as AwayHome).home, port, relay)
    hideLink(bridge.url)
    must(new URL(bridge.url).origin === relay, "it connected somewhere else")
    ownerToken = readFileSync(join((away as AwayHome).home.home, ".rove", "bridge", "token"), "utf8").trim()
    hide(ownerToken)
  })
  for (const run of RUNS)
    await part(async () => {
      now = `${run.name}: starting the browser`
      const browser = await run.engine.launch({ timeout: 30_000 })
      try {
        await walk(browser, run, away as unknown as AwayHome)
      } finally {
        await Promise.race([browser.close(), Bun.sleep(5000)])
      }
    })
})
clearTimeout(limit)
await part(clean)
console.log(`${failures.length ? `relay-live: ${failures.length} failed: ${failures.map(hidden).join(" | ")}` : "relay-live: all passed"}, ${((Date.now() - began) / 1000).toFixed(0)} s`)
process.exit(failures.length ? 1 : 0)
