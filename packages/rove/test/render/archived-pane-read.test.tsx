/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { ArchivedPane } from "../../src/tui-react/workspace/panes/archived-pane"
import { act, renderComponent, waitForFrameText } from "./harness"

test("an archived session whose conversation cannot be read says why, and Try again reads it again", async () => {
  let failing = true
  let reads = 0
  const orchestrator = {
    rpc: { request: async () => ({ turns: [] }) },
    listTasks: () => {
      reads++
      if (failing) throw new Error("daemon socket closed")
      return []
    },
  } as unknown as RemoteOrchestrator
  const { frame, mockMouse } = await renderComponent(
    <ArchivedPane taskId="t-archived" orchestrator={orchestrator} focused={true} onUnarchive={() => {}} />,
    { width: 70, height: 14 },
  )
  const failed = await waitForFrameText(frame, "Could not read this conversation: daemon socket closed")
  expect(failed).toContain("Archived — press ⏎ to unarchive")
  const lines = failed.split("\n")
  const y = lines.findIndex((line) => line.includes("[ Try again ]"))
  expect(y).toBeGreaterThanOrEqual(0)
  const x = (lines[y] as string).indexOf("[ Try again ]") + 2

  failing = false
  await act(async () => {
    await mockMouse.click(x, y)
  })
  await act(async () => {})
  const recovered = await frame()
  expect(reads).toBe(2)
  expect(recovered).not.toContain("Could not read")
  expect(recovered).not.toContain("[ Try again ]")
  expect(recovered).toContain("Archived — press ⏎ to unarchive")
})
