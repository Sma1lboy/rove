/** @jsxImportSource @opentui/react */
import { afterEach, describe, expect, it } from "bun:test"
import { EmptyWorkspacePane } from "../../src/tui-react/workspace/panes/empty-workspace-pane"
import { resetTabsSyncForTests } from "../../src/tui-react/workspace/tabs/tabs-sync"
import { tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { type TabsSyncDaemon, attachTabsDaemon, untilDaemon } from "../tui-react/tabs-sync-daemon"
import { act, renderComponent, settle } from "./harness"

let daemon: TabsSyncDaemon | null = null

afterEach(() => {
  daemon?.detach()
  daemon = null
})

async function seed(
  path: "emptied" | "never-opened",
  reopenAs?: { kind: "engine"; vendor?: string } | { kind: "command" },
): Promise<TabsSyncDaemon> {
  resetTabsSyncForTests()
  const emptied = { tabs: [], activeId: "tab-1", nextOrdinal: 2, ...(reopenAs ? { reopenAs } : {}) }
  daemon = await attachTabsDaemon(path === "emptied" ? { t1: emptied } : {})
  return daemon
}

const seedEmptied = (reopenAs?: { kind: "engine"; vendor?: string } | { kind: "command" }) => seed("emptied", reopenAs)

const render = (focused = true) =>
  renderComponent(<EmptyWorkspacePane taskId="t1" focused={focused} />, { providers: { dialog: true } })

describe("the no-sessions placeholder's keys", () => {
  it("enter reopens a session — in the daemon's tabs, not just this TUI's view", async () => {
    const { tabs } = await seedEmptied()
    const { mockInput } = await render()
    await act(async () => {
      mockInput.pressEnter()
    })
    await settle()
    expect(tabsByTask.get("t1")?.tabs.length).toBe(1)
    await untilDaemon(() => tabs("t1")?.tabs.length === 1)
    expect(tabs("t1")?.tabs.length).toBe(1)
  })

  it("clicking the hint reopens a session, as enter does", async () => {
    const { tabs } = await seedEmptied()
    const { mockMouse, frame } = await render()
    const rows = (await frame()).split("\n")
    const y = rows.findIndex((row) => row.includes("No sessions here"))
    expect(y).toBeGreaterThanOrEqual(0)
    await act(async () => {
      await mockMouse.click((rows[y] ?? "").indexOf("No sessions here") + 1, y)
    })
    await settle()
    expect(tabsByTask.get("t1")?.tabs.length).toBe(1)
    await untilDaemon(() => tabs("t1")?.tabs.length === 1)
  })

  it("reopens the KIND that was closed, not always an engine", async () => {
    await seedEmptied({ kind: "command" })
    const { mockInput } = await render()
    await act(async () => {
      mockInput.pressEnter()
    })
    await settle()
    expect(tabsByTask.get("t1")?.tabs[0]?.kind).toBe("command")
  })

  it("ignores the keys while the pane is not focused", async () => {
    const { tabs } = await seedEmptied()
    const { mockInput } = await render(false)
    await act(async () => {
      mockInput.pressEnter()
    })
    await settle()
    expect(tabsByTask.get("t1")?.tabs.length).toBe(0)
    expect(tabs("t1")?.tabs).toEqual([])
  })
})
