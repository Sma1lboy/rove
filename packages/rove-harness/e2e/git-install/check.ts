import { spawnSync } from "node:child_process"
import { readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"
import {
  ensureHostedSessionHost,
  listHostedSessions,
  writeHosted,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { gitReady } from "@sma1lboy/rove-core/lib/node/process/apple-git.ts"
import { connectOrStartDaemon } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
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

if (HOW) {
  expect(`the press is "${HOW}"`, git?.how === HOW)
  if (HOW === "terminal") await typePassword()
  else console.log(JSON.stringify(await ask("welcome.install", { id: "git" }, { progress: (line) => console.log(`  | ${line}`) })))
  await until("git is no longer missing, without a restart", async () => (await missing()).length === 0, 240)
  console.log(spawnSync("git", ["--version"], { encoding: "utf8" }).stdout?.trim())
}
process.exit(0)
