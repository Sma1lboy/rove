import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { step } from "./steps.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const BASE = process.env.ROVE_IDLE_BASE ?? "main"
const outFlag = process.argv.indexOf("--out")
const out = resolve(outFlag >= 0 ? process.argv[outFlag + 1]! : join(REPO, ".scratch", "idle-compare"))
const holder = mkdtempSync(join(tmpdir(), "rove-main-"))
const main = join(holder, "rove")

function measure(name: string, repo: string): Promise<string> {
  const dir = join(out, name)
  const child = spawn("bun", [join(import.meta.dirname, "idle-cost.ts"), "fetching", "--out", dir], {
    env: { ...process.env, ROVE_IDLE_REPO: repo, ROVE_IDLE_TRACE_SECONDS: "0", ROVE_IDLE_SETTLE_SECONDS: "140" },
    stdio: ["ignore", "inherit", "inherit"],
  })
  return new Promise((ok, fail) => {
    child.on("error", fail)
    child.on("close", (code) => {
      if (code !== 0) return fail(new Error(`measuring ${name} failed (${code})`))
      ok(readFileSync(join(dir, "idle-cost-quiet.md"), "utf8"))
    })
  })
}

try {
  execFileSync("cp", ["-a", REPO, main])
  const git = (...args: string[]) => execFileSync("git", ["-C", main, ...args], { encoding: "utf8" }).trim()
  git("fetch", "-q", "--depth", "1", "origin", BASE)
  git("checkout", "-q", "-f", "FETCH_HEAD")
  console.log(`${BASE} is ${git("rev-parse", "HEAD")}`)
  const [before, after] = await Promise.all([measure("main", main), measure("branch", REPO)])
  step()
  const cost = (text: string) => text.split("###")[0]
  console.log(`\nBoth at once on this machine.\n\n${BASE}\n${cost(before)}\nthis commit\n${cost(after)}`)
} finally {
  rmSync(holder, { recursive: true, force: true })
}
