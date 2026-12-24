import { type SpawnSyncReturns, spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fixesFor } from "@sma1lboy/rove-core/machines/add/setup.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { bunInstallerCommand } from "../../src/cli/bun-runtime.ts"
import { runUpdateSubcommand } from "../../src/cli/commands/update.ts"

let root = ""
let marker = ""
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rove-update-download-"))
  marker = join(root, "script-ran")
  vi.stubEnv("ROVE_HOME_DIR", root)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

const curl = (body: string) => {
  writeFileSync(join(root, "curl"), `#!/bin/sh\n${body}\n`)
  chmodSync(join(root, "curl"), 0o755)
}
const sh = (command: string, args: readonly string[]): SpawnSyncReturns<string> =>
  spawnSync(command, args, { encoding: "utf8", env: { HOME: root, PATH: `${root}:/usr/bin:/bin` } })

async function update(...args: string[]) {
  let text = ""
  let code: number | undefined
  const write = (s: string) => {
    text += s
    return true
  }
  await runUpdateSubcommand(args, {
    spawn: ((command: string, argv: string[]) => {
      const run = sh(command, argv)
      text += run.stdout + run.stderr
      return run
    }) as never,
    stdout: { write },
    stderr: { write },
    exit: ((c: number) => {
      code ??= c
      throw new Error("exit")
    }) as never,
    channel: { get: () => "latest", remember: () => {} },
  }).catch((err: Error) => expect(err.message).toBe("exit"))
  return { text, code }
}

const FAILURES = [
  ["the download fails", "echo 'curl: (7) Failed to connect' >&2; exit 7"],
  ["the connection drops halfway", 'echo "touch $HOME/script-ran"; exit 18'],
  ["the answer is empty", "exit 0"],
] as const

describe.skipIf(process.platform === "win32")("an installer that cannot be downloaded", () => {
  it.each(FAILURES)("rove update fails and says nothing was installed when %s", async (_name, body) => {
    curl(body)
    const { text, code } = await update()
    expect(code).toBe(1)
    expect(text).not.toContain("installed. Two background")
    expect(text).toContain("nothing was installed")
    expect(text).toContain(`still ${CURRENT_VERSION}`)
    expect(existsSync(marker)).toBe(false)
  })

  it.each(FAILURES)("installing Rove on another machine fails when %s", (_name, body) => {
    curl(body)
    const [fix] = fixesFor({ ok: false, code: "NO_ROVE", message: "" }, "box", { host: "box", auth: { kind: "key" } })
    const remote = fix?.kind === "install" ? (fix.argv().at(-1) ?? "") : ""
    const run = sh("/bin/sh", ["-c", remote])
    expect(run.status).not.toBe(0)
    expect(existsSync(marker)).toBe(false)
  })

  it("installing Bun fails when the download fails", () => {
    curl("exit 7")
    const [command = "", ...args] = bunInstallerCommand("linux")
    expect(sh(command, args).status).not.toBe(0)
  })

  it("a downloaded script gets its version and its exit code reaches the caller", async () => {
    curl(`echo 'echo "target=$1"; exit 5'`)
    const { text, code } = await update("0.7.90")
    expect(text).toContain("target=0.7.90")
    expect(text).not.toContain("nothing was installed")
    expect(code).toBe(5)
  })
})
