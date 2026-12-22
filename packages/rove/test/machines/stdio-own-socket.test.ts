import { spawn } from "node:child_process"
import { once } from "node:events"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MachineConfig } from "@sma1lboy/rove-core/machines/registry.ts"
import { machineSocketDir } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { daemonAnswers, ensureStdioForwards, stopStdioForwards } from "@sma1lboy/rove-core/machines/stdio-forward.ts"
import { afterEach, expect, it, vi } from "vitest"

const source = createRequire(import.meta.url).resolve("@sma1lboy/rove-core/machines/stdio-forward.ts")
const config: MachineConfig = { host: "m", auth: { kind: "key" } }

afterEach(() => vi.unstubAllEnvs())

it("another process that reaches the same computer, then dies, leaves this one connected", async () => {
  const home = mkdtempSync(join(tmpdir(), "rove-own-"))
  const bin = join(home, "bin")
  mkdirSync(bin)
  const reply = `process.stdin.on("data", (c) => { for (const l of String(c).split("\\n").filter(Boolean)) process.stdout.write(JSON.stringify({ type: "response", id: JSON.parse(l).id, payload: {} }) + "\\n") })`
  writeFileSync(join(bin, "peer.js"), reply)
  writeFileSync(join(bin, "ssh"), `#!/bin/sh\nexec ${process.execPath} ${join(bin, "peer.js")}\n`)
  chmodSync(join(bin, "ssh"), 0o755)
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`)
  vi.stubEnv("ROVE_MACHINE_TRANSPORT", "stdio")

  const mine = await ensureStdioForwards({ alias: "m", config, home })
  expect(await daemonAnswers(mine)).toBe(true)

  const script = join(home, "other.ts")
  writeFileSync(
    script,
    `import { daemonAnswers, ensureStdioForwards } from ${JSON.stringify(source)}
console.log(await daemonAnswers(await ensureStdioForwards({ alias: "m", config: ${JSON.stringify(config)}, home: ${JSON.stringify(home)} })))
setInterval(() => {}, 1000)
`,
  )
  const other = spawn("bun", [script], { stdio: ["ignore", "pipe", "inherit"] })
  try {
    expect(String((await once(other.stdout, "data"))[0]).trim()).toBe("true")
    expect(readdirSync(machineSocketDir("m", home))).toHaveLength(4)
    const gone = once(other, "exit")
    other.kill("SIGKILL")
    await gone
    expect(await daemonAnswers(await ensureStdioForwards({ alias: "m", config, home }))).toBe(true)
    expect(existsSync(mine)).toBe(true)
    expect(readdirSync(machineSocketDir("m", home))).toHaveLength(2)
  } finally {
    other.kill("SIGKILL")
    stopStdioForwards("m", config, home)
  }
}, 20_000)
