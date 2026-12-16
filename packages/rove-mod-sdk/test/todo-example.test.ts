import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { readModManifest } from "@sma1lboy/rove-daemon/mods/manifest"
import { modLogPath, modStateDir } from "@sma1lboy/rove-daemon/mods/mod-paths"
import { readWidgetLayout, runWidget } from "@sma1lboy/rove-daemon/mods/widget-run"
import { afterEach, describe, expect, it } from "vitest"

const EXAMPLE = join(dirname(fileURLToPath(import.meta.url)), "../examples/todo")

const homes: string[] = []
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

describe("the to-do example", () => {
  const widget = readModManifest(EXAMPLE).manifest.widgets[0]
  if (!widget) throw new Error("the example declares no widget")
  const start = () => {
    const homeDir = mkdtempSync(join(tmpdir(), "rove-widget-"))
    homes.push(homeDir)
    return { modId: "examples.todo", modRoot: EXAMPLE, widget, homeDir, socketPath: "/none", binPath: "rove" }
  }

  it("reads the checklist, and writes no title to the mod's log", async () => {
    const opts = start()
    const state = modStateDir(opts.modId, opts.homeDir)
    mkdirSync(state, { recursive: true })
    writeFileSync(join(state, "todo.md"), "# 今天\n- [ ] 取快递\n- [x] 倒垃圾\n- [ ] 给薄荷浇水\n")
    expect(await runWidget(opts)).toEqual({ total: 3, done: 1, remaining: 2, items: ["取快递", "给薄荷浇水"] })
    expect(readFileSync(modLogPath(opts.modId, opts.homeDir), "utf8")).not.toContain("取快递")
    expect(Object.keys(readWidgetLayout(EXAMPLE, widget))).toEqual(["small", "medium", "lock", "empty"])
  })

  it("fails without a checklist instead of reporting nothing to do", async () => {
    await expect(runWidget(start())).rejects.toThrow(/Put your checklist in .*todo\.md/)
  })
})
