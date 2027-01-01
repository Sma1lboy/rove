import { spawnSync } from "node:child_process"
import { resolve } from "node:path"
import { gitReady } from "@sma1lboy/rove-core/lib/node/process/apple-git.ts"
import { AREA_OPS } from "../../../rove-bridge/src/ops/index.ts"
import type { Missing } from "../../../rove-bridge/src/ops/machines/welcome.ts"
import type { OpContext } from "../../../rove-bridge/src/ops/types.ts"

const ask = async (op: string, args = {}) => AREA_OPS[op]?.run(args, {} as OpContext)

function expect(what: string, ok: boolean): void {
  console.log(`${ok ? "ok" : "NOT OK"}  ${what}`)
  if (!ok) process.exit(1)
}

expect("git is not here", !gitReady())
const { missing } = (await ask("welcome.missing")) as { missing: Missing[] }
console.log(JSON.stringify(missing))
const git = missing.find(({ id }) => id === "git")
expect("the first page hears that git is missing", git !== undefined)
const command = git?.command ?? ""

const rove = resolve(import.meta.dir, "../../../rove/src/cli/rove.ts")
const doctor = spawnSync(process.execPath, ["--conditions=browser", rove, "doctor", "--fix"], { encoding: "utf8" })
const advice = doctor.stdout.split("\n").filter((line) => line.includes(command))
console.log(advice.join("\n"))
expect("rove doctor gives the same command", command !== "" && advice.length > 0)

if (process.platform === "linux") {
  const ran = spawnSync("sh", ["-c", command], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  console.log(`$ ${command}\n${`${ran.stdout}${ran.stderr}`.trim().split("\n").slice(-3).join("\n")}`)
  console.log(spawnSync("git", ["--version"], { encoding: "utf8" }).stdout?.trim())
  expect("the command really installs git", gitReady())
  expect("and it is no longer missing", JSON.stringify(await ask("welcome.missing")) === '{"missing":[]}')
}
process.exit(0)
