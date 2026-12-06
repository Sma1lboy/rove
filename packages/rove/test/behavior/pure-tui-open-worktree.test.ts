import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import {
  type BehaviorEnv,
  DIST_ROVE_CLI,
  closeTui,
  loadNodePty,
  makeBehaviorEnv,
  makeScratchRepo,
  runRove,
} from "./harness.ts"

const nodePty = await loadNodePty()

async function readInvocations(marker: string): Promise<string[]> {
  return readFile(marker, "utf8").then(
    (text) => text.trim().split("\n").filter(Boolean),
    () => [],
  )
}

async function pressUntilInvoked(
  child: { write(data: string): void },
  keys: string,
  marker: string,
  base: number,
): Promise<string[]> {
  const deadline = Date.now() + 15_000
  let lines: string[] = []
  while (Date.now() < deadline) {
    child.write(keys)
    await new Promise((resolve) => setTimeout(resolve, 500))
    lines = await readInvocations(marker)
    if (lines.length > base) return lines
  }
  return lines
}

describe.skipIf(!nodePty)("Pure TUI open-worktree keys (behavior)", () => {
  let env: BehaviorEnv
  let repo: string
  let marker: string

  beforeAll(async () => {
    env = await makeBehaviorEnv()
    repo = await makeScratchRepo(env)
    marker = join(env.home, "editor-opens.log")
    const stateDir = join(env.home, ".config", "rove")
    await mkdir(stateDir, { recursive: true })
    await writeFile(join(stateDir, "state.json"), JSON.stringify({ welcomed: true, "sidebar.rowStyle": "twoLine" }))
    const codeShim = join(env.bin, "code")
    await writeFile(codeShim, `#!/bin/sh\nprintf '%s\\n' "$1" >> "${marker}"\n`)
    await chmod(codeShim, 0o755)
    const add = runRove(["add", repo], env)
    expect(add.code).toBe(0)
  })

  afterAll(async () => {
    await env.dispose()
  })

  it("opens the selected worktree with sidebar o and global ctrl+a then o", async () => {
    const child = nodePty!.spawn("bun", [DIST_ROVE_CLI, repo], {
      cols: 140,
      rows: 40,
      cwd: repo,
      env: env.env as Record<string, string>,
    })
    let raw = ""
    const data = child.onData((chunk) => {
      raw += chunk
    })
    try {
      await vi.waitFor(() => expect(raw).toContain("scratch-repo"), { timeout: 30_000, interval: 100 })

      child.write("\x11")

      const direct = await pressUntilInvoked(child, "o", marker, 0)
      expect(direct.length).toBeGreaterThan(0)
      expect(new Set(direct)).toEqual(new Set([repo]))

      const prefixed = await pressUntilInvoked(child, "\x01o", marker, direct.length)
      expect(prefixed.length).toBeGreaterThan(direct.length)
      expect(new Set(prefixed)).toEqual(new Set([repo]))
    } finally {
      data.dispose()
      await closeTui(child)
    }
  }, 45_000)
})
