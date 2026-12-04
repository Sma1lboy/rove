/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { type TabsState, initialTabs } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { requestNewTab } from "../../src/tui-react/workspace/terminal-tabs-shared"
import { useTabRequests } from "../../src/tui-react/workspace/use-tab-requests"
import { act, renderComponent } from "./harness"

function harnessFor(taskId: string) {
  const writes: TabsState[] = []
  const shells: number[] = []
  const continues: number[] = []
  const stateRef = { current: initialTabs() }
  const io = {
    stateRef,
    propsRef: { current: { taskId } },
    updateRef: {
      current: (next: TabsState) => {
        stateRef.current = next
        writes.push(next)
      },
    },
    tabCloseRef: { current: { closeById: () => {} } },
    activeLeafSizeRef: { current: () => null },
    openNewShellRef: { current: () => shells.push(1) },
    continueInEngineRef: { current: () => continues.push(1) },
  }
  const Probe = () => {
    useTabRequests(io)
    return <text>probe</text>
  }
  return { Probe, writes, shells, continues, stateRef }
}

test("'new shell' runs the task's new-shell action and leaves its own tabs alone", async () => {
  const { Probe, writes, shells } = harnessFor("newtab-shell")
  await renderComponent(<Probe />, { width: 20, height: 4 })
  await act(async () => {})

  await act(async () => {
    requestNewTab("newtab-shell", "shell")
  })

  expect(shells.length).toBe(1)
  expect(writes.length).toBe(0)
})

test("'continue in another engine' opens the continue picker, not a fresh conversation", async () => {
  const { Probe, shells, continues } = harnessFor("newtab-continue")
  await renderComponent(<Probe />, { width: 20, height: 4 })
  await act(async () => {})

  await act(async () => {
    requestNewTab("newtab-continue", "continue")
  })

  expect(continues.length).toBe(1)
  expect(shells.length).toBe(0)
})

test("a request for a task whose tabs aren't mounted waits for that mount", async () => {
  const { Probe, shells } = harnessFor("newtab-cold")
  await act(async () => {
    requestNewTab("newtab-cold", "shell")
  })
  expect(shells.length).toBe(0)

  await renderComponent(<Probe />, { width: 20, height: 4 })
  await act(async () => {})

  expect(shells.length).toBe(1)
})
