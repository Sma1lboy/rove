/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { ModPaneView } from "@sma1lboy/rove-daemon/mods/mod-tree.ts"
import { registerModsPage } from "../../src/tui-react/pages/mods-pages"
import { pageEntries } from "../../src/tui-react/pages/registry"

const tree = { type: "text", text: "hi" } as const
const MAIN: ModPaneView = { plugin: "you.board", name: "Board", id: "main", title: "T", tree }
const SIDE: ModPaneView = { plugin: "you.board", name: "Board", id: "side", title: "S", tree }

test("each mod with an open pane has one rail row under its own name, kept across its redraws", () => {
  const panes = createStateCell<readonly ModPaneView[]>([])
  const stop = registerModsPage({ modPanesSignal: () => panes } as unknown as RemoteOrchestrator)
  const rows = () => pageEntries().filter((entry) => entry.id.startsWith("mod:"))
  expect(rows()).toEqual([])
  panes.set([MAIN, SIDE])
  expect(rows().map((entry) => entry.title())).toEqual(["Board"])
  const before = rows()[0]?.component
  panes.set([{ ...MAIN, title: "redrawn" }])
  expect(rows()[0]?.component).toBe(before)
  panes.set([])
  expect(rows()).toEqual([])
  stop()
})
