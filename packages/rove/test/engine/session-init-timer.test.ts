import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { engineLaunchLine } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { afterEach, expect, test } from "vitest"

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

test.each([
  ["true", 10],
  ["sleep 0.3", 10],
  ["sleep 1", 10],
  ["exec /bin/sleep 20", 1],
])("repo init leaves no timer running beside the engine (init %j, timeout %ds)", (initScript, timeoutSeconds) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rove-init-timer-"))
  tempDirs.push(dir)
  const bin = path.join(dir, "bin")
  const pids = path.join(dir, "timers")
  const out = path.join(dir, "out.log")
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, "sleep"), `#!/bin/sh\necho "$$" >> '${pids}'\nexec /bin/sleep "$@"\n`, {
    mode: 0o755,
  })
  fs.writeFileSync(pids, "")
  const engine = `while read -r p; do kill -0 "$p" 2>/dev/null && echo "timer still running"; done < '${pids}'; echo checked`
  const script = engineLaunchLine(engine, { initScript, timeoutSeconds, platform: "linux" })
  execFileSync("/bin/sh", ["-c", `{ ${script}\n} > '${out}' 2>&1`], {
    cwd: dir,
    stdio: "ignore",
    env: { ...process.env, SHELL: "/usr/bin/true", PATH: `${bin}:${process.env.PATH}` },
  })
  const output = fs.readFileSync(out, "utf8")
  expect(output).toContain("checked")
  expect(output).not.toContain("timer still running")
})
