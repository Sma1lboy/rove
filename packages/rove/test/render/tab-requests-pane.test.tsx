/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { type TabsState, initialTabs, setTabSplit } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useState } from "react"
import { type PaneFocus, useActiveLeaf } from "../../src/tui-react/workspace/tabs/hooks/use-active-leaf"
import { useTabRequests } from "../../src/tui-react/workspace/tabs/hooks/use-tab-requests"
import { requestTabActivation } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { act, renderComponent } from "./harness"

const split = {
  root: {
    kind: "group" as const,
    orientation: "row" as const,
    children: [
      { kind: "leaf" as const, id: "leaf-1", content: null },
      { kind: "leaf" as const, id: "leaf-2", content: ["claude"] },
    ],
  },
  activeLeafId: "leaf-2",
  nextOrdinal: 3,
}

test("opening a waiting item goes to the pane that waits, and to the pane in use when that one is gone", async () => {
  const stateRef = { current: setTabSplit(initialTabs(), "tab-1", split) }
  const nothing = { current: () => {} }
  let active = ""
  let use = (_leaf: string) => {}
  const Probe = () => {
    const [target, focusPane] = useState<PaneFocus | null>(null)
    ;[active, use] = useActiveLeaf(split, target)
    useTabRequests({
      stateRef,
      propsRef: { current: { taskId: "ask" } },
      updateRef: { current: (_next: TabsState) => {} },
      tabCloseRef: { current: { closeById: () => {} } },
      activeLeafSizeRef: { current: () => null },
      openNewConversationRef: nothing,
      openNewShellRef: nothing,
      continueInEngineRef: nothing,
      focusPane,
    })
    return <text>probe</text>
  }
  await renderComponent(<Probe />, { width: 20, height: 4 })
  const open = (pane?: string) => act(async () => requestTabActivation("ask", "tab-1", pane))

  await act(async () => use("leaf-1"))
  await open("leaf-2")
  expect(active).toBe("leaf-2")

  await act(async () => use("leaf-1"))
  await open("leaf-2")
  expect(active).toBe("leaf-2")

  await act(async () => use("leaf-1"))
  await open("leaf-9")
  expect(active).toBe("leaf-1")
  await open()
  expect(active).toBe("leaf-1")
})
