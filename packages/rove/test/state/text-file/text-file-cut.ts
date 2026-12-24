import { createHash } from "node:crypto"
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { NEXT, openRoom, replaceFile, swap } from "@sma1lboy/rove-daemon/daemon/infra/replace-file.ts"

const [file, runtime, then] = process.argv.slice(2) as [string, string, string]
if (runtime === "gap") Object.defineProperty(process.versions, "bun", { value: undefined })
const revOf = (text: string) => createHash("sha256").update(text).digest("hex")
const of = (path: string) => revOf(readFileSync(path, "utf8"))
const room = openRoom(dirname(file), of)
const next = join(room.at, NEXT)
const probe = join(dirname(file), "probe")
writeFileSync(next, "mine")
writeFileSync(probe, "probe")
const swaps = swap(next, probe) && swap(next, probe)
rmSync(probe)
let looked = false
const reply = replaceFile(room, file, {
  base: revOf("old"),
  mine: revOf("mine"),
  of: (path) => {
    if (then === "killed") process.exit(0)
    const rev = of(path)
    if (!looked) writeFileSync(file, "second")
    looked = true
    return rev
  },
})
const texts = readdirSync(dirname(file), { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => readFileSync(join(dirname(file), entry.name), "utf8"))
console.log(JSON.stringify({ swaps, reply, file: readFileSync(file, "utf8"), texts: texts.sort() }))
