/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { type TabsState, initialTabs } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useTabRequests } from "../../src/tui-react/workspace/tabs/hooks/use-tab-requests"
import { requestNewTab } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { act, renderComponent } from "./harness"

function harnessFor(taskId: string) {
  const writes: TabsState[] = []
  const chats: number[] = []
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
    openNewConversationRef: { current: () => chats.push(1) },
    openNewShellRef: { current: () => shells.push(1) },
    continueInEngineRef: { current: () => continues.push(1) },
    focusPane: () => {},
  }
  const Probe = () => {
    useTabRequests(io)
    return <text>probe</text>
  }
  return { Probe, writes, chats, shells, continues, stateRef }
}

test("'new conversation' runs the task's ctrl+t new-conversation action", async () => {
  const { Probe, chats, writes } = harnessFor("newtab-chat")
  await renderComponent(<Probe />, { width: 20, height: 4 })
  await act(async () => {})

  await act(async () => {
    requestNewTab("newtab-chat", "chat")
  })

  expect(chats.length).toBe(1)
  expect(writes.length).toBe(0)
})

test("'new shell' runs the task's new-shell action and leaves its own tabs alone", async () => {
  const { Probe, writes, chats, shells } = harnessFor("newtab-shell")
  await renderComponent(<Probe />, { width: 20, height: 4 })
  await act(async () => {})

  await act(async () => {
    requestNewTab("newtab-shell", "shell")
  })

  expect(chats.length).toBe(0)
  expect(shells.length).toBe(1)
  expect(writes.length).toBe(0)
})

test("'continue in another engine' opens the continue picker, not a fresh conversation", async () => {
  const { Probe, chats, continues } = harnessFor("newtab-continue")
  await renderComponent(<Probe />, { width: 20, height: 4 })
  await act(async () => {})

  await act(async () => {
    requestNewTab("newtab-continue", "continue")
  })

  expect(continues.length).toBe(1)
  expect(chats.length).toBe(0)
})

test("a request for a task whose tabs aren't mounted waits for that mount", async () => {
  const { Probe, chats } = harnessFor("newtab-cold")
  await act(async () => {
    requestNewTab("newtab-cold", "chat")
  })
  expect(chats.length).toBe(0)

  await renderComponent(<Probe />, { width: 20, height: 4 })
  await act(async () => {})

  expect(chats.length).toBe(1)
})
