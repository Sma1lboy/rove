import { spawn } from "node:child_process"
import { once } from "node:events"
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { connect } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"

const stdioForward = createRequire(import.meta.url).resolve("@sma1lboy/rove-core/machines/stdio-forward.ts")

it("a one-shot call exits when its own work is done, even while another process uses its relay", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-relay-"))
  const bin = join(dir, "bin")
  mkdirSync(bin)
  writeFileSync(join(bin, "ssh"), "#!/bin/sh\necho relayed\nexec cat\n")
  chmodSync(join(bin, "ssh"), 0o755)
  const script = join(dir, "one-shot.ts")
  writeFileSync(
    script,
    `import { ensureStdioForwards } from ${JSON.stringify(stdioForward)}
import { localDaemonSocketPath } from ${JSON.stringify(stdioForward.replace("stdio-forward.ts", "ssh-args.ts"))}
await ensureStdioForwards({ alias: "m", config: { host: "m", auth: { kind: "agent" } }, home: ${JSON.stringify(dir)} })
console.log(localDaemonSocketPath("m", ${JSON.stringify(dir)}))
for await (const _ of process.stdin) {}
`,
  )
  const oneShot = spawn("bun", [script], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ROVE_HOME_DIR: dir },
    stdio: ["pipe", "pipe", "inherit"],
  })
  const exited = once(oneShot, "exit")
  const [path] = await once(oneShot.stdout, "data")
  const other = connect(String(path).trim())
  try {
    const [greeting] = await once(other, "data")
    expect(String(greeting)).toBe("relayed\n")
    other.write("ping\n")
    const [echoed] = await once(other, "data")
    expect(String(echoed)).toBe("ping\n")

    oneShot.stdin.end()
    expect(await exited).toEqual([0, null])
  } finally {
    other.destroy()
    oneShot.kill("SIGKILL")
  }
}, 15_000)
