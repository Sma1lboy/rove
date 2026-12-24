import { spawn } from "node:child_process"
import { mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { realFile } from "@sma1lboy/rove-daemon/daemon/infra/real-file.ts"
import { readTextAt } from "@sma1lboy/rove-daemon/text-file.ts"

const [way, rounds, target] = process.argv.slice(2) as [string, string, string?]

function rival(file: string): void {
  for (let n = 1; n <= Number(rounds); n++) {
    if (way === "over") {
      writeFileSync(`${file}.t`, `theirs ${n}`)
      renameSync(`${file}.t`, file)
    } else {
      renameSync(file, `${file}~`)
      writeFileSync(file, `theirs ${n}`)
      rmSync(`${file}~`)
    }
    const until = performance.now() + Math.random() / 4
    while (performance.now() < until);
  }
}

async function main(): Promise<void> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "rove-text-renames-")))
  const file = join(dir, "n.md")
  writeFileSync(file, "theirs 0")
  const other = spawn("bun", [import.meta.filename, way, rounds, file], { stdio: "inherit" })
  let running = true
  other.on("exit", () => {
    running = false
  })
  let looks = 0
  let misnamed = 0
  let vanished = 0
  while (running) {
    for (let i = 0; i < 50; i++) {
      looks++
      if (realFile(file).path !== file) misnamed++
      if (readTextAt(file) === null && way === "over") vanished++
    }
    await new Promise((resolve) => setImmediate(resolve))
  }
  rmSync(dir, { recursive: true })
  console.log(JSON.stringify({ looks, misnamed, vanished }))
}

if (target) rival(target)
else await main()
