import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"

it.skipIf(process.platform === "win32")(
  "finds a program installed after Rove started, in a folder Rove added to its PATH",
  () => {
    const home = mkdtempSync(join(tmpdir(), "rove-which-"))
    const script = `
    import { chmodSync, mkdirSync, writeFileSync } from "node:fs"
    import { whichNow } from "@sma1lboy/rove-core/lib/node/process/which.ts"
    const dir = ${JSON.stringify(join(home, "later"))}
    process.env.PATH += ":" + dir
    const before = whichNow("late-program")
    mkdirSync(dir)
    writeFileSync(dir + "/late-program", "#!/bin/sh\\n")
    chmodSync(dir + "/late-program", 0o755)
    console.log(before, whichNow("late-program"))
  `
    try {
      const out = spawnSync("bun", ["-e", script], { cwd: join(__dirname, "../.."), encoding: "utf8" })
      expect(out.stdout.trim()).toBe(`null ${join(home, "later", "late-program")}`)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  },
)
