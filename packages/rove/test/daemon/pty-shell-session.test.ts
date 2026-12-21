import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { PtyChild, PtyDriver } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { SHELL_SESSION_MARK } from "@sma1lboy/rove-daemon/daemon/pty/pty-shell-session.ts"
import { afterEach, expect, it } from "vitest"

let dir: string
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

function recordingHost() {
  const seen = { argv: [] as readonly string[], input: "" }
  const exit = Promise.withResolvers<{ code: number; signal: null }>()
  const driver: PtyDriver = (request) => {
    seen.argv = request.argv
    return {
      pid: 1,
      exited: exit.promise,
      write: (data: string) => {
        seen.input += data
      },
      resize() {},
      close() {},
      kill() {},
    } as unknown as PtyChild
  }
  return { host: new PtyHost({ driver }), seen, exit }
}

it.skipIf(process.platform === "win32")(
  "runs a marked launch inside an interactive login shell, so a suspended engine has a prompt to come back to",
  async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rove-shell-session-"))
    const { host, seen, exit } = recordingHost()
    const script = `${SHELL_SESSION_MARK}claude 'fix it'`
    host.open("t::tab-1", { cwd: dir, command: ["/bin/zsh", "-ilc", script] }, {}, () => {})

    expect(seen.argv).toEqual(["/bin/zsh", "-il"])
    const file = /^ \. '(.+)'\r$/.exec(seen.input)?.[1] ?? ""
    expect(fs.readFileSync(file, "utf8")).toContain(script)
    expect(fs.statSync(file).mode & 0o077).toBe(0)
    expect(host.list()[0]).toMatchObject({ command: ["/bin/zsh", "-ilc", script], launchRunning: true })

    exit.resolve({ code: 0, signal: null })
    await exit.promise
    await Promise.resolve()
    expect(fs.existsSync(file)).toBe(false)
  },
)

it("leaves an unmarked one-shot command as it was given", () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rove-shell-session-"))
  const { host, seen } = recordingHost()
  host.open("t::tab-1", { cwd: dir, command: ["/bin/zsh", "-ilc", "exec btop"] }, {}, () => {})

  expect(seen.argv).toEqual(["/bin/zsh", "-ilc", "exec btop"])
  expect(seen.input).toBe("")
})
