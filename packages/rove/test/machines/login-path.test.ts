import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { discoverMachine } from "@sma1lboy/rove-core/machines/discover.ts"
import { createRemoteLink, rxPath } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { afterEach, expect, test } from "vitest"

const STATUS = JSON.stringify({ socketPath: "/r/d.sock", ptySocketPath: "/r/p.sock", roveVersion: "9.9.9" })

function executable(file: string, body: string): void {
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
}

function machineWithInteractiveOnlyPath(): { remoteHome: string; sshDir: string } {
  const root = mkdtempSync(join(tmpdir(), "rove-lp-"))
  const remoteHome = join(root, "remote")
  const sshDir = join(root, "bin")
  mkdirSync(join(remoteHome, "tools"), { recursive: true })
  mkdirSync(sshDir)
  writeFileSync(join(remoteHome, ".bash_profile"), ". ~/.bashrc\n")
  writeFileSync(
    join(remoteHome, ".bashrc"),
    'case $- in *i*) ;; *) return ;; esac\necho "welcome to the box"\nexport PATH="$HOME/tools:$PATH"\n',
  )
  executable(join(remoteHome, "tools", "rove"), `echo '${STATUS}'`)
  executable(join(remoteHome, "tools", "hello-tool"), "echo hello from tools")
  executable(
    join(sshDir, "ssh"),
    `for a; do c=$a; done\nexec env -i HOME='${remoteHome}' SHELL=/bin/bash PATH=/usr/bin:/bin /bin/sh -c "$c"`,
  )
  return { remoteHome, sshDir }
}

const realPath = process.env.PATH
afterEach(() => {
  process.env.PATH = realPath
})

test("a rove and tools that only an interactive rc puts on PATH are found by discovery and by rx", async () => {
  const { remoteHome, sshDir } = machineWithInteractiveOnlyPath()
  process.env.PATH = `${sshDir}:${realPath}`
  const home = mkdtempSync(join(tmpdir(), "rove-lph-"))
  const config = { host: "box", auth: { kind: "key" as const } }

  const found = await discoverMachine("box", config, { home })
  expect(found.ok && found.status.roveVersion).toBe("9.9.9")
  expect(found.ok && found.loginPath?.split(":")[0]).toBe(join(remoteHome, "tools"))

  const worktree = mkdtempSync(join(tmpdir(), "rove-lpw-"))
  const dir = await createRemoteLink(
    {
      ws: { machine: "box", taskId: "T1", path: worktree },
      repo: "/x",
      sshArgv: [join(sshDir, "ssh")],
      engineNotes: [],
      ...(found.ok && found.loginPath ? { loginPath: found.loginPath } : {}),
    },
    home,
  )
  expect(spawnSync(rxPath(dir), ["hello-tool"], { encoding: "utf8" }).stdout).toBe("hello from tools\n")
})
