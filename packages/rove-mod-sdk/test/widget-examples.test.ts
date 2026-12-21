import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { readModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { modLogPath, modStateDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { readWidgetLayout, runWidget } from "@sma1lboy/rove-daemon/mods/widget-run.ts"
import { afterEach, describe, expect, it } from "vitest"

const EXAMPLES = join(dirname(fileURLToPath(import.meta.url)), "../examples")

const homes: string[] = []
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

function example(name: string, homeDir = mkdtempSync(join(tmpdir(), "rove-widget-"))) {
  homes.push(homeDir)
  const modRoot = join(EXAMPLES, name)
  const widget = readModManifest(modRoot).manifest.widgets[0]
  if (!widget) throw new Error(`${name} declares no widget`)
  return { modId: `examples.${name}`, modRoot, widget, homeDir, socketPath: "/none", binPath: "rove" }
}

function put(opts: ReturnType<typeof example>, file: string, text: string): void {
  const state = modStateDir(opts.modId, opts.homeDir)
  mkdirSync(state, { recursive: true })
  writeFileSync(join(state, file), text)
}

describe("the widget examples", () => {
  it("read the sample data, each with a layout that passes", async () => {
    const homeDir = mkdtempSync(join(tmpdir(), "rove-widget-"))
    const first = example("todo", homeDir)
    execFileSync("node", [join(EXAMPLES, "widget-samples.mjs"), dirname(dirname(modStateDir(first.modId, homeDir)))])
    const values: Record<string, unknown> = {}
    for (const name of ["todo", "next-meeting", "scoreboard", "signups", "unread-mail", "team-messages", "launch"]) {
      const opts = example(name, homeDir)
      expect(readWidgetLayout(opts.modRoot, opts.widget).colors, name).toBeDefined()
      values[name] = await runWidget(opts)
    }
    expect(values).toMatchObject({
      todo: { remaining: 3, total: 5 },
      "next-meeting": { ahead: 1, title: "Budget review", place: "Cedar + video" },
      scoreboard: { wins: 4, losses: 2, rate: 67 },
      signups: { week: 4092, last_week: 3754, last_total: 7554, compare: "9% ahead of last week" },
      "unread-mail": { unread: 4 },
      "team-messages": { waiting: 4 },
      launch: { left: 31, total: 38, open: 3 },
    })
    expect(values["next-meeting"]).toMatchObject({ notes: ["Bring the Q1 numbers", "Decide on the team offsite"] })
  })

  it("to-do: reads the checklist, and writes no title to the mod's log", async () => {
    const opts = example("todo")
    put(opts, "todo.md", "# 今天\n- [ ] 取快递\n- [x] 倒垃圾\n- [ ] 给薄荷浇水\n")
    expect(await runWidget(opts)).toEqual({ total: 3, done: 1, remaining: 2, items: ["取快递", "给薄荷浇水"] })
    expect(readFileSync(modLogPath(opts.modId, opts.homeDir), "utf8")).not.toContain("取快递")
  })

  it("to-do: fails without a checklist instead of reporting nothing to do", async () => {
    await expect(runWidget(example("todo"))).rejects.toThrow(/Put your checklist in .*todo\.md/)
  })

  it("next meeting: skips the one that is over, and joins a folded line", async () => {
    const opts = example("next-meeting")
    const event = (start: string, name: string) =>
      `BEGIN:VEVENT\r\nDTSTART:${start}\r\nSUMMARY:${name}\r\nEND:VEVENT\r\n`
    put(opts, "calendar.ics", `${event("20200101T090000Z", "Over")}${event("20990101T090000Z", "Long\r\n  name")}`)
    expect(await runWidget(opts)).toMatchObject({ ahead: 1, title: "Long name", starts: Date.UTC(2099, 0, 1, 9) })
    put(opts, "calendar.ics", event("20200101T090000Z", "Over"))
    expect(await runWidget(opts)).toMatchObject({ ahead: 0, title: "", notes: [] })
  })
})
