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
import {
  limitedDiff,
  limitedFiles,
  limitedFolder,
  limitedHits,
  limitedPreview,
} from "@sma1lboy/rove-client/worktree/limited-review.ts"
import { worktreeDiffFile } from "@sma1lboy/rove-client/worktree/review-read.ts"
import { filesInside } from "@sma1lboy/rove-core/worktree/limited/confirm.ts"
import { readInside } from "@sma1lboy/rove-core/worktree/limited/read-inside.ts"
import { searchTextOnce } from "@sma1lboy/rove-core/worktree/text-search.ts"
import { inSteps } from "@sma1lboy/rove-daemon/steps.ts"
import { EDIT_MAX_BYTES, readingInside, writingFile } from "@sma1lboy/rove-daemon/text-file.ts"
import { here, overShell } from "./over-shell.ts"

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
writeFileSync(join(root, ".gitignore"), "out/\n")
for (const [home, name] of [
  [join(root, "docs"), "in.log"],
  [outside, "OUTSIDE.log"],
] as const) {
  mkdirSync(join(home, "out"))
  writeFileSync(join(home, "out", name), "")
}
const before = readdirSync(outside).length

const file = join(root, "docs", "s.md")
const dir = join(root, "docs")
const whole = { wholeUpTo: 1000 }
let n = 0
const text = async (exec: typeof here) => (await readInside(exec, root, file, "s.md", whole)).bytes.toString("utf8")
const kinds: Record<string, () => unknown> = {
  write: () => inSteps(writingFile(root, `docs/n${n++ % 50}.md`, `x${n}`, null, { strict: true })),
  text: () => inSteps(readingInside(root, file, EDIT_MAX_BYTES)),
  read: () => text(here),
  "read-shell": () => text(overShell),
  search: async () => limitedHits(root, undefined, await searchTextOnce(root, { query: "needle" })),
  files: () => limitedFiles(root),
  ignored: () => limitedFiles(root, true),
  "files-shell": () => filesInside(overShell, root, root, ["docs/s.md", "docs/OUTSIDE.md"]),
  folder: () => limitedFolder(root, "docs", dir),
  diff: () =>
    limitedPreview(
      root,
      "docs/s.md",
      () => true,
      () => worktreeDiffFile(root, "docs/s.md", "working"),
    ),
  untracked: () =>
    limitedPreview(
      root,
      "docs/",
      () => true,
      () => worktreeDiffFile(root, "docs/", "working"),
    ),
  list: () => limitedDiff(root),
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
