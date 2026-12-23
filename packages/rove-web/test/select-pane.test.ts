import { beforeEach, expect, test } from "bun:test"
import type { SplitView, TabRow } from "rove-bridge/protocol"
import type { AppModel } from "../src/model.ts"
import { activeLeafOf, activeLeaves, selectPane, setActiveLeaf } from "../src/split/split-actions.tsx"
import { createStore } from "../src/store.ts"

const split: SplitView = {
  root: {
    kind: "group",
    orientation: "row",
    children: [
      { kind: "leaf", id: "leaf-1", title: null, own: true },
      { kind: "leaf", id: "leaf-2", title: null, own: false },
    ],
  },
  activeLeafId: "leaf-1",
}
const tab = { id: "tab-1", kind: "engine", title: null, split } as unknown as TabRow

function modelWith(tabs: Record<string, readonly TabRow[]>) {
  const picked: (string | null)[][] = []
  const store = createStore<Readonly<Record<string, readonly TabRow[]>>>(tabs)
  const model = { tabs: store, select: (...args: (string | null)[]) => picked.push(args) } as unknown as AppModel
  return { model, store, picked }
}

beforeEach(() => activeLeaves.set({}))

test("opening a waiting item goes to the pane that waits, not the one used last", () => {
  const { model, picked } = modelWith({ t: [tab] })
  setActiveLeaf("t", "tab-1", split, "leaf-1")
  selectPane(model, "t", "tab-1", "leaf-2")
  expect(picked).toEqual([["t", "tab-1"]])
  expect(activeLeafOf("t", tab, split)).toBe("leaf-2")
})

test("a pane that was closed leaves the pane in use alone", () => {
  const { model, picked } = modelWith({ t: [tab] })
  setActiveLeaf("t", "tab-1", split, "leaf-2")
  selectPane(model, "t", "tab-1", "leaf-9")
  selectPane(model, "t", "tab-1")
  expect(picked).toHaveLength(2)
  expect(activeLeafOf("t", tab, split)).toBe("leaf-2")
})

test("a session whose tabs are not loaded yet goes to the pane once they are", () => {
  const { model, store } = modelWith({})
  selectPane(model, "t", "tab-1", "leaf-2")
  store.set({ other: [] })
  expect(activeLeafOf("t", tab, split)).toBe("leaf-1")
  store.set({ t: [tab] })
  expect(activeLeafOf("t", tab, split)).toBe("leaf-2")
})
