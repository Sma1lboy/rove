import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { placeNew, swap } from "@sma1lboy/rove-daemon/daemon/infra/replace-file.ts"
import { readTextAt, writeTextAt } from "@sma1lboy/rove-daemon/text-file.ts"

const [ms, runtime, target] = process.argv.slice(2) as [string, string, string?]

function rival(file: string): void {
  const mine = `${file}.t`
  const took: string[] = []
  let saves = 0
  const end = Date.now() + Number(ms)
  while (Date.now() < end) {
    writeFileSync(mine, String(++saves))
    for (;;) {
      if (swap(mine, file)) {
        took.push(readFileSync(mine, "utf8"))
        break
      }
      if (placeNew(mine, file)) break
    }
    rmSync(mine, { force: true })
    const until = Date.now() + Math.random() * 3
    while (Date.now() < until);
  }
  writeFileSync(`${file}.result`, JSON.stringify({ saves, took }))
}

async function race(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "rove-text-race-"))
  const file = join(dir, "n.md")
  writeFileSync(file, "0")
  const other = spawn("bun", [import.meta.filename, ms, "rival", file], { stdio: "inherit" })
  if (runtime === "gap") Object.defineProperty(process.versions, "bun", { value: undefined })
  let running = true
  const done = new Promise((resolve) => other.on("exit", resolve)).then(() => {
    running = false
  })
  const replaced: string[] = []
  let conflicts = 0
  let turns = 0
  while (running) {
    const disk = readTextAt(file)
    if (disk && !disk.text.startsWith("r:")) {
      if (++turns % 4 === 0) await new Promise((resolve) => setTimeout(resolve, 4))
      const reply = writeTextAt(file, `r:${disk.text}`, disk.rev)
      if ("rev" in reply) replaced.push(disk.text)
      else conflicts++
    }
    await new Promise((resolve) => setImmediate(resolve))
  }
  await done
  const { saves, took } = JSON.parse(readFileSync(`${file}.result`, "utf8")) as { saves: number; took: string[] }
  const copies = readdirSync(dir)
    .filter((name) => /^n\.rove-[0-9a-f]{8}\.md$/.test(name))
    .map((name) => readFileSync(join(dir, name), "utf8"))
  const found = new Set([...took, ...replaced, ...copies, readFileSync(file, "utf8")])
  const lost = Array.from({ length: saves }, (_, n) => n + 1).filter((version) => !found.has(String(version)))
  const left = readdirSync(dir).filter((name) => name.startsWith(".rove-"))
  rmSync(dir, { recursive: true })
  console.log(JSON.stringify({ saves, saved: replaced.length, conflicts, copies: copies.length, lost, left }))
}

if (target) rival(target)
else await race()
