import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Terminal } from "@xterm/headless"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { type BehaviorEnv, DIST_ROVE_CLI, closeTui, loadNodePty, makeBehaviorEnv } from "./harness.ts"

const nodePty = await loadNodePty()

const RELEASE = {
  tag_name: "v0.0.1",
  html_url: "https://example.invalid/v0.0.1",
  body: "## Patch Changes\n\n- [tui] Open **Files** and run `rove doctor`.\n",
}

describe.skipIf(!nodePty)("release notes in the built CLI (behavior)", () => {
  let env: BehaviorEnv

  beforeAll(async () => {
    env = await makeBehaviorEnv()
  })

  afterAll(async () => {
    await env.dispose()
  })

  it("shows formatted Markdown, not its marks", async () => {
    const preload = join(env.home, "releases.ts")
    const release = JSON.stringify(RELEASE)
    await writeFile(
      preload,
      `globalThis.fetch = async (url) => Response.json(String(url).includes("/tags/") ? ${release} : [${release}])\n`,
    )
    const cols = 80
    const rows = 40
    const screen = new Terminal({ cols, rows, allowProposedApi: true })
    const child = nodePty!.spawn("bun", [DIST_ROVE_CLI, "update", "list"], {
      cols,
      rows,
      cwd: env.home,
      env: { ...env.env, BUN_OPTIONS: `--preload ${preload}` } as Record<string, string>,
    })
    const data = child.onData((chunk) => screen.write(chunk))
    const text = () =>
      Array.from({ length: rows }, (_, y) => screen.buffer.active.getLine(y)?.translateToString(true) ?? "").join("\n")
    try {
      await vi.waitFor(() => expect(text()).toContain("Open Files and run rove doctor."), {
        timeout: 20_000,
        interval: 100,
      })
      expect(text()).not.toContain("##")
    } finally {
      data.dispose()
      await closeTui(child)
      screen.dispose()
    }
  }, 40_000)
})
