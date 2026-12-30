import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { claim, release, sweepStale } from "./away/cleanup.ts"
import { expect } from "./steps.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const WAYS = ["moved", "deleted", "replaced", "killed", "moved-killed", "restarted"] as const
type Way = (typeof WAYS)[number]
const WATCH_MS = 5_000

const { values } = parseArgs({
  options: {
    app: { type: "string", default: join(REPO, "packages/rove-desktop/release/mac-arm64/Rove.app") },
    rove: { type: "string" },
    way: { type: "string", multiple: true, default: [...WAYS] },
    repeat: { type: "string", default: "1" },
    restart: { type: "string", default: "rove daemon restart" },
    "expect-ended": { type: "boolean", default: false },
  },
})
const source = resolve(values.app)
if (process.platform !== "darwin") throw new Error("macOS only")
if (!existsSync(source)) throw new Error(`no app at ${source}: run \`bun run pack\` in packages/rove-desktop`)
const unknown = values.way.filter((way) => !(WAYS as readonly string[]).includes(way))
if (unknown.length) throw new Error(`--way takes ${WAYS.join(", ")}, not ${unknown.join(", ")}`)

const TMP = "/private/tmp"
await sweepStale(TMP, console.log)

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function until<T>(what: string, look: () => T | null | undefined | false, ms = 40_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) {
    const got = look()
    if (got) return got
  }
  throw new Error(`never: ${what}`)
}

function pidIn(file: string): number | null {
  try {
    const pid = Number.parseInt(readFileSync(file, "utf8"), 10)
    return pid > 0 && alive(pid) ? pid : null
  } catch {
    return null
  }
}

const copyApp = (from: string, to: string) => execFileSync("cp", ["-Rc", from, to])

function anotherBuild(to: string): void {
  copyApp(source, to)
  execFileSync("plutil", ["-replace", "CFBundleVersion", "-string", "999.0.0", join(to, "Contents/Info.plist")])
  execFileSync("codesign", ["--force", "--sign", "-", to], { stdio: "ignore" })
}

async function run(way: Way): Promise<{ way: Way; survived: Record<string, boolean> }> {
  const root = mkdtempSync(join(TMP, "rove-away-gone-"))
  claim(root)
  const home = join(root, "home")
  const project = join(root, "project")
  for (const dir of [home, project]) mkdirSync(dir)
  const app = join(root, "Rove.app")
  copyApp(source, app)
  const rove = values.rove ? resolve(values.rove) : join(root, "rove")
  if (!values.rove) {
    const entry = join(REPO, "packages/rove/src/cli/rove.ts")
    writeFileSync(rove, `#!/bin/sh\nexec "${process.execPath}" --conditions=browser "${entry}" "$@"\n`)
    chmodSync(rove, 0o755)
  }
  const enginePid = join(root, "engine.pid")
  const engine = join(root, "engine.sh")
  const restart = join(root, "restart")
  const restarted = join(root, "restarted.log")
  const step = `if [ -e "${restart}" ]; then rm "${restart}"; { ${values.restart}; } > "${restarted}.part" 2>&1; echo "exit $?" >> "${restarted}.part"; mv "${restarted}.part" "${restarted}"; fi`
  writeFileSync(engine, `#!/bin/sh\necho $$ > "${enginePid}"\nwhile :; do ${step}; sleep 1; done\n`)
  const env = { HOME: home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", TMPDIR: `${root}/`, LANG: "en_US.UTF-8" }
  const desktop = { ...env, ROVE_DESKTOP_BIN: rove, ROVE_DESKTOP_USER_DATA: join(root, "ud") }
  const state = join(home, ".rove")
  let failed = true
  try {
    execFileSync("open", ["-g", "-n", "-a", app, "--args", "--use-mock-keychain"], { env: desktop })
    const appPid = await until("the app", () => {
      const out = execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 26 })
      const line = out.split("\n").find((one) => one.includes(`${app}/Contents/MacOS/`))
      return line ? Number.parseInt(line, 10) : null
    })
    const daemon = await until("a daemon started by the app", () => pidIn(join(state, "daemon.pid")))
    execFileSync(rove, ["api", "add", "--repo", project, "--command", `sh ${engine}`, "--start"], { env, stdio: "ignore" })
    const session = await until("the session's process", () => pidIn(enginePid))
    const host = await until("the PTY host", () => pidIn(join(state, "pty.pid")))
    expect(pidIn(join(state, "daemon.pid")), "the app's own daemon still runs").toBe(daemon)
    let current = daemon
    if (way === "restarted") {
      writeFileSync(restart, "")
      const said = await until("the restart from inside the session", () => existsSync(restarted) && readFileSync(restarted, "utf8"))
      console.log(said.trim())
      expect(said).toContain("exit 0")
      current = await until("a daemon after the restart", () => pidIn(join(state, "daemon.pid")))
      expect(current, "the restart replaced the daemon").not.toBe(daemon)
    }
    const before = { session, host, daemon: current }

    const away = join(root, "Elsewhere.app")
    if (way === "moved" || way === "moved-killed" || way === "restarted") renameSync(app, away)
    if (way === "deleted") rmSync(app, { recursive: true })
    if (way === "replaced") {
      renameSync(app, away)
      anotherBuild(app)
    }
    process.kill(appPid, way.endsWith("killed") ? "SIGKILL" : "SIGTERM")
    await until("the app to quit", () => !alive(appPid))
    for (const end = Date.now() + WATCH_MS; Date.now() < end && Object.values(before).some(alive); ) await Bun.sleep(100)
    const survived = Object.fromEntries(Object.entries(before).map(([name, pid]) => [name, alive(pid)]))
    failed = Object.values(survived).includes(false)
    return { way, survived }
  } finally {
    if (failed)
      for (const name of ["daemon.log", "pty.log"])
        if (existsSync(join(state, name))) console.log(`--- ${name}\n${readFileSync(join(state, name), "utf8").slice(-2000)}`)
    const problems = await release(root, false)
    if (problems.length) console.error(problems.join("\n"))
  }
}

const wanted = !values["expect-ended"]
const wrong: string[] = []
for (const way of values.way as Way[]) {
  for (let n = 1; n <= Number(values.repeat); n++) {
    const { survived } = await run(way)
    const line = `${way} ${n}/${values.repeat}: ${Object.entries(survived).map(([name, ok]) => `${name} ${ok ? "kept" : "ENDED"}`).join(", ")}`
    console.log(line)
    if (Object.values(survived).some((ok) => ok !== wanted)) wrong.push(line)
  }
}
expect(wrong, `the session, its host and the daemon ${wanted ? "outlive" : "end with"} the app`).toEqual([])
