import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join, resolve } from "node:path"
import type { Page } from "@playwright/test"

export const WIN = process.platform === "win32"
export const ROOT = realpathSync.native(process.env.CLIENTS_ROOT ?? mkdtempSync(join(process.platform === "darwin" ? "/private/tmp" : tmpdir(), "rove-cl-")))
export const HOME = join(ROOT, "home")
export const PREFIX = join(ROOT, "cur")
export const SHOTS = resolve(process.env.CLIENTS_SHOTS ?? join(ROOT, "shots"))
export const REPO = join(ROOT, "acme-api")
export const REAL = process.env.CLIENTS_REAL === "1"
export const BIN = WIN ? join(PREFIX, "rove.cmd") : join(PREFIX, "bin/rove")
const slash = (p: string) => p.replaceAll("\\", "/")
for (const d of [HOME, PREFIX, SHOTS, join(HOME, ".config/rove"), join(HOME, ".runtime"), join(ROOT, "tmp")]) mkdirSync(d, { recursive: true })

const GIT = Object.fromEntries(["AUTHOR", "COMMITTER"].flatMap((w) => [[`GIT_${w}_NAME`, "dev"], [`GIT_${w}_EMAIL`, "dev@example.com"]]))
const KEEP = /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|PROGRAMDATA|PROGRAMFILES.*|COMMONPROGRAM.*|NUMBER_OF_PROCESSORS|PROCESSOR_.*|OS|DISPLAY|XAUTHORITY|LANG|USER|USERNAME|LOGNAME|ANTHROPIC_BASE_URL|ANTHROPIC_AUTH_TOKEN|PLAYWRIGHT_BROWSERS_PATH|PSMODULE.*|ALLUSERSPROFILE|PUBLIC|COMPUTERNAME)$/i
const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => KEEP.test(k))) as Record<string, string>
const pathKey = Object.keys(base).find((k) => k.toLowerCase() === "path") ?? "PATH"
export const env: Record<string, string> = {
  ...base,
  ...GIT,
  [pathKey]: [WIN ? PREFIX : join(PREFIX, "bin"), base[pathKey]].join(delimiter),
  HOME,
  USERPROFILE: HOME,
  ROVE_HOME_DIR: HOME,
  SHELL: "/bin/bash",
  LANG: "en_US.UTF-8",
  TMPDIR: join(ROOT, "tmp"),
  ...(WIN ? { APPDATA: join(HOME, "AppData/Roaming"), LOCALAPPDATA: join(HOME, "AppData/Local"), TEMP: join(ROOT, "tmp"), TMP: join(ROOT, "tmp") } : { XDG_RUNTIME_DIR: join(HOME, ".runtime") }),
}
if (WIN) for (const d of [env.APPDATA, env.LOCALAPPDATA]) mkdirSync(d as string, { recursive: true })

export const sleep = (ms: number) => Bun.sleep(ms)
export const until = async (ask: () => unknown, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await Promise.resolve().then(ask).catch(() => false)) return true
  return false
}
let failed = 0
let part = ""
export const at = (name: string) => console.log(`\n== ${(part = name)}`)
export const check = (what: string, ok: unknown, detail: unknown = "") => {
  if (!ok) failed++
  console.log(`${ok ? "PASS" : "FAIL"} [${part}] ${what}${ok || detail === "" ? "" : ` :: ${JSON.stringify(detail)?.slice(0, 900)}`}`)
}
const quote = (a: string) => (/^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${a.replaceAll('"', '\\"')}"`)
export const run = (bin: string, args: string[], seconds = 120, cwd = ROOT) => {
  const r = WIN
    ? spawnSync([bin, ...args].map(quote).join(" "), { cwd, env, encoding: "utf8", shell: true, timeout: seconds * 1000 })
    : spawnSync(bin, args, { cwd, env, encoding: "utf8", timeout: seconds * 1000 })
  return { code: r.status, out: r.stdout ?? "", err: `${r.stderr ?? ""}${r.error ?? ""}` }
}
export const rove = (...args: string[]) => run(BIN, args)
export const api = (...args: string[]): any => {
  const r = rove("api", ...args)
  try {
    return JSON.parse(r.out)
  } catch {
    return { error: `${r.code} ${r.out.slice(0, 300)} ${r.err.slice(0, 600)}` }
  }
}
export const npm = (...args: string[]) => run("npm", args, 300)
export const version = () => rove("--version").out.trim()
export const TGZ = () => resolve(process.env.CLIENTS_TGZ as string)
export const install = (what: string) => {
  const r = npm("install", "-g", "--prefix", PREFIX, "--no-audit", "--no-fund", what)
  check(`npm installs ${what.includes("tgz") ? "the frozen package" : what}`, r.code === 0 && existsSync(BIN), r.err.slice(-800) || r.out.slice(-400))
}
export function seed(): void {
  copyFileSync(join(import.meta.dirname, "stand-in.mjs"), join(HOME, "claude.mjs"))
  const engine = REAL ? {} : { "engineCommand.claude": `node ${slash(join(HOME, "claude.mjs"))}` }
  writeFileSync(join(HOME, ".config/rove/state.json"), JSON.stringify({ welcomed: true, skillHintSeen: "1", locale: "en", "sidebar.rowStyle": "twoLine", ...engine }))
  if (REAL) writeFileSync(join(HOME, ".claude.json"), JSON.stringify({ hasCompletedOnboarding: true, lastOnboardingVersion: "99.0.0", theme: "dark", bypassPermissionsModeAccepted: true }))
  mkdirSync(join(REPO, "src"), { recursive: true })
  writeFileSync(join(REPO, "src/math.ts"), "export function add(a: number, b: number) {\n  return a + b\n}\n")
  writeFileSync(join(REPO, "README.md"), "# acme-api\n")
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-qm", "first"]]) execFileSync("git", args, { cwd: REPO, env })
}
export const pids = new Set<number>()
export const note = (pid: number | undefined) => pid && pids.add(pid)
export interface Web {
  readonly url: string
  readonly proc: ChildProcess
}
export async function web(port: number, more: string[] = []): Promise<Web> {
  const args = ["--web", "--port", String(port), "--no-qr", ...more]
  const proc = WIN ? spawn([BIN, ...args].map(quote).join(" "), { cwd: ROOT, env, shell: true }) : spawn(BIN, args, { cwd: ROOT, env })
  note(proc.pid)
  let seen = ""
  const url = () => (more.includes("relay") ? /^(https?:\/\/\S+\/#code=\S+)/m : /^open: (\S+)/m).exec(seen)?.[1]
  proc.stdout?.on("data", (d) => (seen += d))
  proc.stderr?.on("data", (d) => (seen += d))
  await until(() => url() || proc.exitCode !== null, 60_000)
  if (!url()) throw new Error(`rove --web did not start: ${seen.replace(/(token|code)=[^\s&]+/g, "$1=…").slice(-900)}`)
  return { url: url() as string, proc }
}
export const stopTree = (proc: ChildProcess) => {
  if (proc.exitCode !== null || !proc.pid) return
  if (WIN) spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"])
  else proc.kill("SIGTERM")
}
export async function end(): Promise<never> {
  const r = rove("daemon", "stop")
  console.log("daemon stop", r.code, r.out.trim().slice(0, 200))
  for (const name of ["pty.pid", "daemon.pid"]) {
    const pid = Number.parseInt(existsSync(join(HOME, ".rove", name)) ? readFileSync(join(HOME, ".rove", name), "utf8") : "", 10)
    if (pid > 1) try { process.kill(pid, "SIGTERM") } catch {}
  }
  if (failed) for (const f of ["daemon.log", "pty.log"]) if (existsSync(join(HOME, ".rove", f))) console.log(`--- ${f}\n${readFileSync(join(HOME, ".rove", f), "utf8").split("\n").filter((l) => !l.includes("idle-stop grace")).join("\n").slice(-6000)}`)
  console.log(`\n${failed ? `${failed} failed` : "all passed"}; root ${ROOT}`)
  process.exit(failed ? 1 : 0)
}
export const shot = (page: Page, name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`), timeout: 15_000 }).catch((e) => console.log(`no picture ${name}: ${String(e).slice(0, 100)}`))
export const main = async (go: () => Promise<void>) => {
  await go().catch((e: Error) => check("ran to the end", false, (e.stack ?? String(e)).slice(0, 900)))
  await end()
}
