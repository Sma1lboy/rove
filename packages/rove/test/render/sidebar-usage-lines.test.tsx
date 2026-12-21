/** @jsxImportSource @opentui/react */
import { expect, test } from "bun:test"
import type { UsageSnapshotMap } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { SidebarUsageLines } from "../../src/tui-react/panes/sidebar/usage-lines"
import { isolateHome, renderComponent } from "./harness"

isolateHome()

const window = (kind: string, label: string, percent: number) => ({ kind, label, percent, resetsAt: null })

test("the rail's foot draws one quota slot: the engine of the session in view, at its tightest window", async () => {
  const usage = createStateCell<UsageSnapshotMap | null>(
    new Map([
      ["claude", { capturedAt: Date.now(), windows: [window("weekly", "7d", 80), window("session", "5h", 50)] }],
      ["codex", { capturedAt: Date.now(), windows: [window("session", "5h", 5)] }],
    ]) as unknown as UsageSnapshotMap,
  )
  const draw = async (vendor?: string) => {
    const { frame } = await renderComponent(<SidebarUsageLines usage={usage} width={30} vendor={vendor} />, {
      width: 30,
      height: 4,
      providers: { dialog: true },
    })
    return (await frame()).split("\n").filter((line) => line.trim())
  }
  expect(await draw()).toEqual([" Claude ━━━━━━━━━━━━━━ 7d 80% "])
  expect(await draw("codex")).toEqual([" Codex ━━━━━━━━━━━━━━━━ 5h 5% "])
})

test("with usage set to read what is left, the figure counts down", async () => {
  patchStateFile({ "usage.show": "left" })
  const usage = createStateCell<UsageSnapshotMap | null>(
    new Map([
      ["claude", { capturedAt: Date.now(), windows: [window("session", "5h", 42)] }],
    ]) as unknown as UsageSnapshotMap,
  )
  const { frame } = await renderComponent(<SidebarUsageLines usage={usage} width={30} />, {
    width: 30,
    height: 2,
    providers: { kv: true, dialog: true },
  })
  expect(await frame()).toContain("5h 58%")
})
