import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { step } from "./steps.ts"
const assets = join(import.meta.dirname, "../../rove-web/dist/assets")
const file = join(assets, readdirSync(assets).find((f) => /^worker-/.test(f)) as string)
const old = readFileSync(file, "utf8")
const cpu = old.replaceAll("getContext(`2d`)", "getContext(`2d`,{willReadFrequently:!0})").replaceAll("{alpha:!1}", "{alpha:!1,willReadFrequently:!0}").replaceAll("{alpha:!0}", "{alpha:!0,willReadFrequently:!0}")
if (cpu === old) throw new Error("nothing patched")
for (const [name, code] of [["gpu", old], ["cpu", cpu], ["gpu", old], ["cpu", cpu], ["gpu", old], ["cpu", cpu]] as const) {
  writeFileSync(file, code)
  const run = Bun.spawnSync(["timeout", "150", "bun", "e2e/web-phone-links-real.ts"], { cwd: join(import.meta.dirname, ".."), env: { ...process.env, ONLY: "direct", DEBUG: "pw:browser" }, stdout: "pipe", stderr: "pipe" })
  const out = run.stdout.toString()
  const err = run.stderr.toString()
  console.log(`=== ${name} exit ${run.exitCode}\n${out}\n--- stderr\n${err.split("\n").filter((l) => !/<launching>|--/.test(l)).slice(-40).join("\n")}`)
  step()
}
