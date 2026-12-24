import { execFileSync, spawn } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readInside } from "@sma1lboy/rove-core/worktree/limited/read-inside.ts"
import { inSteps } from "@sma1lboy/rove-daemon/steps.ts"
import { writingFile } from "@sma1lboy/rove-daemon/text-file.ts"

const SWAP = `const fs=require("fs");const [r,o,ready,most]=process.argv.slice(2);const d=r+"/docs",k=r+"/docs-real",l=r+"/lnk";
const hold=()=>{const u=process.hrtime.bigint()+BigInt(Math.floor(Math.random()*Number(most)));while(process.hrtime.bigint()<u);};
fs.symlinkSync(o,l);fs.writeFileSync(ready,"");
for(;;){try{fs.renameSync(d,k);fs.renameSync(l,d);hold();fs.renameSync(d,l);fs.renameSync(k,d);hold()}catch(e){}}`

const [kind, amount] = process.argv.slice(2) as [string, string]
const top = realpathSync(mkdtempSync(join(tmpdir(), "rove-limited-race-")))
const root = join(top, "wt")
const outside = join(top, "outside")
mkdirSync(join(root, "docs"), { recursive: true })
mkdirSync(outside)
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, stdio: "ignore" })
git("init")
writeFileSync(join(root, "docs", "s.md"), "needle first\n")
git("add", "-A")
git("commit", "-m", "one")
writeFileSync(join(root, "docs", "s.md"), "needle INSIDE\n")
writeFileSync(join(root, "docs", "u.md"), "needle INSIDE\n")
for (const name of ["s.md", "u.md", "OUTSIDE.md"]) writeFileSync(join(outside, name), "needle OUTSIDE\n")
const before = readdirSync(outside).length

const file = join(root, "docs", "s.md")
let n = 0
const kinds: Record<string, () => unknown> = {
  write: () => inSteps(writingFile(root, `docs/n${n++ % 50}.md`, `x${n}`, null, { strict: true })),
  read: async () => (await readInside(root, file, "s.md", 1000)).bytes.toString("utf8"),
}

const ready = join(top, "ready")
writeFileSync(join(top, "swap.cjs"), SWAP)
const rival = spawn("node", [join(top, "swap.cjs"), root, outside, ready, "400000"], { stdio: "ignore" })
while (!existsSync(ready)) await Bun.sleep(5)
const work = kinds[kind] as () => unknown
const most = amount.endsWith("ms") ? Number.POSITIVE_INFINITY : Number(amount)
const end = amount.endsWith("ms") ? Date.now() + Number.parseInt(amount) : Number.POSITIVE_INFINITY
let tries = 0
let inside = 0
let leaked = 0
let first: string | undefined
while (tries < most && Date.now() < end) {
  tries++
  try {
    const shown = JSON.stringify(await work())
    if (shown?.includes("OUTSIDE")) {
      leaked++
      first ??= shown
    } else if (/INSIDE|"rev"|docs\/|s\.md/.test(shown ?? "")) inside++
  } catch {}
  if (tries % 500 === 0) await new Promise((resolve) => setImmediate(resolve))
}
rival.kill("SIGKILL")
await new Promise((resolve) => rival.on("exit", resolve))
const landed = readdirSync(outside).length - before
const changed = ["s.md", "u.md", "OUTSIDE.md"].filter(
  (name) => readFileSync(join(outside, name), "utf8") !== "needle OUTSIDE\n",
)
rmSync(top, { recursive: true, force: true })
console.log(JSON.stringify({ kind, tries, inside, leaked, landed, changed, first }))
