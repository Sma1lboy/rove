import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { PREFIX, claim, release } from "../away/cleanup.ts"
import { api, seedHome, stopHome } from "../tour/seed.ts"
import { startBridge, stopBridge } from "../tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../../..")
const OUT = "/tmp/iphone-resize"
const ID = process.env.PHONE_ID as string
const STEP_MS = 90_000
const OPEN_MS = 160_000
const WARM_MS = 7 * 60_000
const LAUNCH_MS = 11 * 60_000
const ENGINE_MS = 9 * 60_000
const BLANK = 200
const ROW_PX = 15
const INK_PER_ROW = 2000
const ENGINES = (process.env.ENGINES ?? "ghostty xterm").split(" ")
const STEPS = ["1-printed", "2-keyboard-up", "3-keyboard-down", "4-landscape", "5-portrait", "6-much-output", "7-much-output-keyboard-up", "8-output-ended"]
type Look = { terminal: boolean; engine?: string; ink?: number; page?: [number, number]; seen?: [number, number]; canvases?: { name: string; ink?: number; shown?: [number, number] }[] }

await mkdir(OUT, { recursive: true })
const log = (line: string) => {
  console.log(line)
  appendFileSync(join(OUT, "steps.txt"), `${new Date().toISOString().slice(11, 19)} ${line}\n`)
}
async function command(ms: number, ...args: string[]): Promise<number | null> {
  const proc = Bun.spawn(args, { stdout: "ignore", stderr: "ignore" })
  const timer = setTimeout(() => proc.kill("SIGKILL"), ms)
  const code = await proc.exited
  clearTimeout(timer)
  if (code !== 0) log(`${args.slice(1, 4).join(" ")} ended with ${code}`)
  return code
}
const sim = (ms: number, ...args: string[]) => command(ms, "xcrun", "simctl", ...args)

const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
const roveDir = join(REPO, "packages/rove")
const { version } = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8"))
const home = await seedHome("full", root, roveDir, version)
const task = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
const bridge = await startBridge(home)
const up = new URL(bridge.url)
const lines = join(root, "lines.sh")
const flood = join(root, "flood.sh")
await writeFile(lines, `clear\ni=0\nwhile [ $i -lt 40 ]; do echo "line $i of the terminal"; i=$((i+1)); done\ntouch '${join(root, "printed-")}'"$1"\n`)

const inject = readFileSync(join(import.meta.dirname, "inject.js"), "utf8")
let walk = 0
let engine = ""
let asked = 0
let base: Look | null = null
let ended = ""
let began = 0
let running: { step: string; from: number } | null = null
let finished = false
const results = new Map<string, string>()
let give: ((job: object) => void) | null = null
const queue: object[] = []
const answers = new Map<number, (said: { value?: unknown; error?: string }) => void>()

async function page<T>(name: string, arg?: string, ms = 12_000): Promise<T> {
  const id = ++asked
  const said = new Promise<{ value?: unknown; error?: string }>((done) => answers.set(id, done))
  if (give) give({ id, name, arg })
  else queue.push({ id, name, arg })
  const got = await Promise.race([said, Bun.sleep(ms).then(() => ({ value: undefined, error: `the page gave no answer to ${name} in ${ms} ms` }))])
  answers.delete(id)
  if (got.error) throw new Error(got.error)
  return got.value as T
}

async function load(): Promise<void> {
  walk++
  base = null
  queue.length = 0
  give = null
  await sim(20_000, "terminate", ID, "com.apple.mobilesafari")
  await sim(60_000, "openurl", ID, `http://localhost:${server.port}/?term=${engine}&task=${task}&walk=${walk}${up.hash}`)
}

async function warm(): Promise<void> {
  engine = ENGINES[0] as string
  const from = Date.now()
  await load()
  let quick = 0
  let got: Look | null = null
  while (quick < 3 && Date.now() - from < WARM_MS) {
    const asked = Date.now()
    got = await page<Look>("look", undefined, 10_000).catch(() => null)
    quick = got?.terminal && Date.now() - asked < 1000 ? quick + 1 : 0
    await Bun.sleep(1000)
  }
  await sim(60_000, "io", ID, "screenshot", join(OUT, "warm.png"))
  log(`WARM ${quick < 3 ? "never got quick" : "ready"} after ${Date.now() - from} ms ${JSON.stringify(got)}`)
}

async function open(): Promise<string> {
  await load()
  let last = ""
  for (const end = Date.now() + 60_000; Date.now() < end; await Bun.sleep(1000)) {
    try {
      const got = await page<Look>("look", undefined, 5000)
      last = JSON.stringify(got).slice(0, 200)
      if (!got.terminal) continue
      await Bun.sleep(3000)
      for (let tries = 1; tries <= 2; tries++) {
        await page("type", `bash ${lines} ${engine}\r`)
        for (const late = Date.now() + 15_000; Date.now() < late; await Bun.sleep(200)) if (existsSync(join(root, `printed-${engine}`))) return `opened, 40 lines printed at try ${tries}`
      }
      return "opened, typed twice, the shell never ran it"
    } catch (err) {
      last = String(err)
    }
  }
  return `the terminal never opened: ${last}`
}

async function check(q: URLSearchParams): Promise<string> {
  const step = q.get("step") as string
  const name = `${engine}-${step}`
  const read = async (tag: string): Promise<Look | string> => {
    const got = await page<Look>("look").catch((err) => String(err))
    await sim(30_000, "io", ID, "screenshot", join(OUT, `${name}${tag}.png`))
    log(`READ ${name}${tag} ${JSON.stringify(got)}`)
    return got
  }
  const still = ended && !existsSync(ended)
  await Bun.sleep(3000)
  let got = await read("")
  const firstOpen = typeof got !== "string" && got.terminal
  const first = typeof got === "string" ? 0 : (got.ink ?? 0)
  if (first < BLANK) {
    await Bun.sleep(3000)
    got = await read("-again")
  }
  const wrong: string[] = []
  if (typeof got === "string") wrong.push(got)
  else if (!got.terminal) wrong.push("no terminal on the page")
  else {
    base ??= got
    const [w, h] = got.page as [number, number]
    const covered = (base.seen as [number, number])[1] - (got.seen as [number, number])[1]
    const want = q.get("want")
    if (got.engine !== engine) wrong.push(`the engine is ${got.engine}`)
    const tall = Math.max(0, ...(got.canvases ?? []).map((one) => one.shown?.[1] ?? 0))
    const least = Math.floor(tall / ROW_PX) * INK_PER_ROW
    if (first < BLANK && !firstOpen) wrong.push("the terminal was not on the page at the first look")
    else if (first < BLANK) wrong.push(`BLANK text canvas, ink ${first}, 3 s later ${got.ink}`)
    else if (first < least) wrong.push(`THIN, ink ${first} where a full screen has at least ${least}`)
    if (!existsSync(join(root, `printed-${engine}`))) wrong.push("the 40 lines never ran")
    if (/^[678]/.test(step) && !existsSync(`${ended}-began`)) wrong.push("the heavy output never began")
    if (step.startsWith("8") && !existsSync(ended)) wrong.push("the heavy output did not end")
    if (want === "up" && covered < 150) wrong.push(`the keyboard covers only ${covered} px`)
    if (want === "down" && covered > 150) wrong.push(`the keyboard still covers ${covered} px`)
    if (want === "landscape" && w <= h) wrong.push(`not landscape, ${w}x${h}`)
    if (want !== "landscape" && w >= h) wrong.push(`not portrait, ${w}x${h}`)
    if (step.startsWith("7") && !still) wrong.push("the output had ended before the keyboard was up")
  }
  const took = Date.now() - (running?.from ?? Date.now())
  running = null
  const verdict = wrong.length ? `RED ${wrong.join("; ")}` : "ok"
  results.set(name, verdict)
  log(`STEP ${name} ${verdict} (${took} ms; ${q.get("how")}; keyboard ${q.get("keyboard")})`)
  return verdict
}

async function desk(verb: string, q: URLSearchParams): Promise<string> {
  if (verb === "begin") {
    began ||= Date.now()
    running = { step: q.get("step") as string, from: Date.now() }
    return "go"
  }
  if (verb === "open") return open()
  if (verb === "check") return check(q)
  if (verb === "blur") return page<string>("blur")
  if (verb === "flood") {
    ended = join(root, `ended-${engine}`)
    await writeFile(flood, `touch '${ended}-began'\nend=$((SECONDS+55))\ni=0\nwhile [ $SECONDS -lt $end ]; do echo "much output, line $i, and some more words"; i=$((i+1)); [ $((i%15)) -eq 0 ] && sleep 0.05; done\ntouch '${ended}'\n`)
    await page("type", `bash ${flood}\r`)
    return "output runs for 55 s"
  }
  if (verb === "ended") {
    for (const end = Date.now() + 60_000; Date.now() < end; await Bun.sleep(500)) if (existsSync(ended)) return "the output ended by itself"
    return "the output did not end in 60 s"
  }
  finished = true
  return "bye"
}

const server = Bun.serve<{ far: WebSocket; wait: (string | Uint8Array)[] }>({
  port: 0,
  hostname: "127.0.0.1",
  idleTimeout: 0,
  async fetch(req, server) {
    const url = new URL(req.url)
    if (url.pathname.startsWith("/__desk/")) return new Response(await desk(url.pathname.slice(8), url.searchParams).catch((err) => `failed: ${String(err)}`))
    if (url.pathname === "/__next") {
      if (url.searchParams.get("walk") !== String(walk)) return Response.json({ old: true })
      const ready = queue.shift()
      if (ready) return Response.json(ready)
      return Response.json(
        await new Promise<object>((done) => {
          const timer = setTimeout(() => take({}), 8000)
          const take = (job: object) => {
            clearTimeout(timer)
            if (give === take) give = null
            done(job)
          }
          give = take
        }),
      )
    }
    if (url.pathname === "/__say") {
      const said = (await req.json()) as { id: number }
      answers.get(said.id)?.(said)
      return Response.json({})
    }
    const headers = new Headers(req.headers)
    headers.set("host", up.host)
    if (headers.has("origin")) headers.set("origin", up.origin)
    headers.delete("accept-encoding")
    if (req.headers.get("upgrade") === "websocket") {
      const offered = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((one) => one.trim()).filter(Boolean)
      const far = new WebSocket(`ws://${up.host}${url.pathname}${url.search}`, { protocols: offered, headers: { origin: up.origin, cookie: req.headers.get("cookie") ?? "" } } as never)
      far.binaryType = "arraybuffer"
      const answer = offered.length ? { "sec-websocket-protocol": offered.find((one) => !one.startsWith("rove.bearer.")) as string } : undefined
      return server.upgrade(req, { data: { far, wait: [] }, headers: answer }) ? undefined : new Response("no", { status: 400 })
    }
    const got = await fetch(`${up.origin}${url.pathname}${url.search}`, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(), redirect: "manual" })
    const out = new Headers(got.headers)
    out.delete("content-encoding")
    out.delete("content-length")
    const main = url.pathname === "/" || req.headers.get("sec-fetch-dest") === "document"
    if (!main || url.searchParams.get("walk") !== String(walk) || !(got.headers.get("content-type") ?? "").includes("text/html")) return new Response(got.body, { status: got.status, headers: out })
    out.set("content-security-policy", `connect-src 'self' ws://localhost:${server.port} blob: data:`)
    out.set("cache-control", "no-store")
    return new Response((await got.text()).replace("<head>", () => `<head><script>${inject.replace("__WALK__", String(walk))}</script>`), { status: got.status, headers: out })
  },
  websocket: {
    maxPayloadLength: 256 * 1024 * 1024,
    open(ws) {
      const { far, wait } = ws.data
      far.onopen = () => {
        for (const m of wait.splice(0)) far.send(m)
      }
      far.onmessage = (e) => void ws.send(typeof e.data === "string" ? e.data : new Uint8Array(e.data as ArrayBuffer))
      far.onclose = () => ws.close()
    },
    message(ws, m) {
      const { far, wait } = ws.data
      if (far.readyState === 1) far.send(m)
      else wait.push(m as string)
    },
    close(ws) {
      ws.data.far.close()
    },
  },
})

await warm()
for (const name of ENGINES) {
  const test = name === "ghostty" ? "testGhostty" : "testXterm"
  engine = name
  ended = ""
  running = null
  finished = false
  began = 0
  log(`ENGINE ${name}`)
  const proc = Bun.spawn(
    ["xcodebuild", "test-without-building", "-project", "TermTouch.xcodeproj", "-scheme", "TermTouch", "-destination", `id=${ID}`, "-derivedDataPath", "/tmp/touch-dd", "-resultBundlePath", `/tmp/touch-${name}.xcresult`, `-only-testing:TouchTests/TouchTests/${test}`],
    { cwd: import.meta.dirname, env: { ...process.env, TEST_RUNNER_DESK: `http://127.0.0.1:${server.port}` }, stdout: Bun.file(join(OUT, `xcodebuild-${name}.txt`)), stderr: "inherit" },
  )
  const from = Date.now()
  let over = false
  void proc.exited.then(() => {
    over = true
  })
  while (!over && !finished) {
    await Bun.sleep(500)
    const now = running as { step: string; from: number } | null
    const most = now?.step.startsWith("1") ? OPEN_MS : STEP_MS
    const late = now && Date.now() - now.from > most
    if (!late && (began ? Date.now() - began < ENGINE_MS : Date.now() - from < LAUNCH_MS)) continue
    const why = late ? `RED no result within ${most / 1000} s` : began ? `RED the whole walk of ${name} passed ${ENGINE_MS / 60_000} minutes` : `RED Xcode did not start the test in ${LAUNCH_MS / 60_000} minutes, the page was never opened`
    if (now) results.set(`${name}-${now.step}`, why)
    log(`STEP ${name}-${now?.step ?? "between steps"} ${why}`)
    await sim(30_000, "io", ID, "screenshot", join(OUT, `${name}-stopped.png`))
    break
  }
  await Promise.race([proc.exited, Bun.sleep(20_000)])
  if (!over) proc.kill("SIGKILL")
  await proc.exited
}

let good = 0
log("RESULT")
for (const name of ENGINES)
  for (const step of STEPS) {
    const verdict = results.get(`${name}-${step}`) ?? "RED never reached"
    if (verdict === "ok") good++
    log(`  ${name}-${step}: ${verdict}`)
  }
log(`${good} of ${STEPS.length * ENGINES.length} steps ok`)
await stopBridge(bridge)
stopHome(home)
await release(root, false)
process.exit(good === STEPS.length * ENGINES.length ? 0 : 1)
