import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import {
  ensureHostedSessionHost,
  listHostedSessions,
  writeHosted,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { gitReady } from "@sma1lboy/rove-core/lib/node/process/apple-git.ts"
import { appendInstallerDirs } from "@sma1lboy/rove-core/lib/node/process/installer-dirs.ts"
import { connectOrStartDaemon } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { createBridgeApi } from "../../../rove-bridge/src/ops/api.ts"
import { AREA_OPS } from "../../../rove-bridge/src/ops/index.ts"
import type { Missing } from "../../../rove-bridge/src/ops/machines/welcome.ts"
import type { OpContext } from "../../../rove-bridge/src/ops/types.ts"

const HOW = process.env.EXPECT_HOW
const PASSWORD = process.env.TYPE_PASSWORD ?? ""

const ask = async (op: string, args = {}, ctx: Partial<OpContext> = {}) => AREA_OPS[op]?.run(args, ctx as OpContext)
const missing = async () => ((await ask("welcome.missing")) as { missing: Missing[] }).missing

function expect(what: string, ok: boolean): void {
  console.log(`${ok ? "ok" : "NOT OK"}  ${what}`)
  if (!ok) process.exit(1)
}

async function until(what: string, look: () => boolean | Promise<boolean>, seconds: number): Promise<void> {
  const end = Date.now() + seconds * 1000
  while (!(await look()) && Date.now() < end) await Bun.sleep(300)
  expect(what, await look())
}

function runs(program: string): boolean {
  return readdirSync("/proc").some((pid) => {
    try {
      return /^\d+$/.test(pid) && readFileSync(`/proc/${pid}/comm`, "utf8").trim() === program
    } catch {
      return false
    }
  })
}

async function typePassword(): Promise<void> {
  const api = createBridgeApi(await connectOrStartDaemon())
  const { taskId } = (await ask("welcome.install", { id: "git" }, { api })) as { taskId: string }
  const host = await ensureHostedSessionHost()
  await until("a terminal tab opened and sudo waits in it", () => runs("sudo"), 30)
  await Bun.sleep(1000)
  expect("nothing was installed before the password", !gitReady())
  const session = (await listHostedSessions(host.rpc)).find(({ key }) => key.startsWith(taskId))
  expect("the tab belongs to the session the page was told about", session !== undefined)
  await writeHosted(host.rpc, session?.key ?? "", `${PASSWORD}\r`)
}

const press = async (op: string, id: string) =>
  console.log(JSON.stringify(await ask(op, { id }, { progress: (line) => console.log(`  | ${line}`) })))

async function onWindows(): Promise<void> {
  const api = createBridgeApi(await connectOrStartDaemon())
  console.log("the daemon runs, started before git was there")
  const refused = await ask("engine.install", { id: "claude" }).catch((err: { code?: string }) => err.code)
  expect("an agent cannot be installed yet, and says why", refused === "NEEDS_GIT")
  await press("welcome.install", "git")
  const broken = join(process.env.LOCALAPPDATA ?? "", "Programs", "nodejs")
  mkdirSync(broken, { recursive: true })
  writeFileSync(join(broken, "half.txt"), "left by an install that stopped")
  await press("welcome.install", "node")
  const aside = readdirSync(dirname(broken)).filter((name) => name.startsWith("nodejs-old-"))
  expect("a broken Node.js folder was moved aside, not deleted", existsSync(join(broken, "..", aside[0] ?? "-", "half.txt")))
  expect("nothing is missing any more, without a restart", (await missing()).length === 0)
  console.log(Bun.which("git"), Bun.which("node"), resolveSessionShell())

  const repo = mkdtempSync(join(tmpdir(), "first-repo-"))
  const git = (...args: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: repo, encoding: "utf8", env: process.env })
  git("init", "-b", "main")
  git("commit", "--allow-empty", "-m", "first")
  const added = await api.verb<{ taskId: string; worktreePath?: string }>("add", [
    `--repo=${repo}`,
    "--title=first",
    "--worktree-only=true",
  ])
  const { task } = await api.verb<{ task: { worktreePath: string } }>("get-task", [`--task-id=${added.taskId}`])
  expect("the same daemon makes a worktree", existsSync(join(task.worktreePath, ".git")))
  await api.verb("tab-new", [
    `--task-id=${added.taskId}`,
    "--kind=shell",
    "--type=(git --version; node --version; echo end) > seen.txt 2>&1",
  ])
  const seen = join(task.worktreePath, "seen.txt")
  await until("a terminal tab runs git and node", () => existsSync(seen) && /end/.test(readFileSync(seen, "utf8")), 60)
  console.log(readFileSync(seen, "utf8").trim())
  await press("engine.install", "claude")
  expect("an agent can be installed now", true)
}

if (process.platform === "win32") appendInstallerDirs()
expect("git is not here", !gitReady())
const before = await missing()
console.log(JSON.stringify(before))
const git = before.find(({ id }) => id === "git")
expect("the first page hears that git is missing", git !== undefined)
const command = git?.command ?? ""

const rove = resolve(import.meta.dir, "../../../rove/src/cli/rove.ts")
const doctor = spawnSync(process.execPath, ["--conditions=browser", rove, "doctor", "--fix"], { encoding: "utf8" })
const advice = doctor.stdout.split("\n").filter((line) => line.includes(command))
console.log(advice.join("\n"))
expect("rove doctor gives the same command", command !== "" && advice.length > 0)

if (process.platform === "win32") await onWindows()
else if (HOW) {
  expect(`the press is "${HOW}"`, git?.how === HOW)
  if (HOW === "terminal") await typePassword()
  else await press("welcome.install", "git")
  await until("git is no longer missing, without a restart", async () => (await missing()).length === 0, 240)
  console.log(spawnSync("git", ["--version"], { encoding: "utf8" }).stdout?.trim())
}
process.exit(0)
