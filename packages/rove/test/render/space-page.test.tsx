/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { SpacePage } from "../../src/tui-react/component/space-page"
import { pageEntries } from "../../src/tui-react/pages/registry"
import { registerSpacesPage } from "../../src/tui-react/pages/spaces-pages"
import { act, renderComponent } from "./harness"

const info = (space: string, title: string) => ({ space, title, version: 1, good: 1, shared: false })
const BOARD = info("local.board/board", "发版看板")

test("each space has a rail row under its own title, gone when the space is", () => {
  const told = createStateCell<unknown>(null)
  const stop = registerSpacesPage({ rawChannelSignal: () => told })
  const rows = () => pageEntries().filter((entry) => entry.id.startsWith("space:"))
  expect(rows()).toEqual([])
  told.set({ spaces: [BOARD, info("local.notes/board", "Notes")] })
  expect(rows().map((entry) => entry.title())).toEqual(["发版看板", "Notes"])
  const before = rows()[0]?.component
  told.set({ spaces: [{ ...BOARD, version: 2 }] })
  expect(rows().map((entry) => entry.component)).toEqual([before as never])
  told.set({ spaces: [] })
  expect(rows()).toEqual([])
  stop()
})

test("Enter opens the space in the browser, and says to start the web page when it is not running", async () => {
  const running: { web?: string } = {}
  const opened: string[] = []
  const told = createStateCell<unknown>({ spaces: [BOARD] })
  const orchestrator = {
    rawChannelSignal: () => told,
    rpc: { request: async () => ({ spaces: [BOARD], ...running }) },
  } as unknown as RemoteOrchestrator
  const { frame, mockInput } = await renderComponent(
    <SpacePage
      orchestrator={orchestrator}
      space={BOARD.space}
      focused
      onClose={() => {}}
      open={(url) => opened.push(url)}
    />,
    { width: 80, height: 12 },
  )
  expect(await frame()).toContain("发版看板")
  await act(async () => mockInput.pressEnter())
  expect(await frame()).toContain("rove --web")
  expect(opened).toEqual([])
  running.web = "http://127.0.0.1:7890"
  await act(async () => mockInput.pressEnter())
  expect(await frame()).toContain("127.0.0.1:7890")
  expect(opened).toEqual(["http://127.0.0.1:7890/?space=local.board%2Fboard"])
})
