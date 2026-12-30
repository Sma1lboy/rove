import { afterAll, beforeEach, expect, test } from "bun:test"
import type { ReactElement } from "react"
import type { SplitView, TabRow, TabStatus, TaskRow } from "rove-bridge/protocol"
import type { BlockItem } from "../src/blocks/block-items.tsx"
import type { AppModel } from "../src/model.ts"

const before = (["localStorage", "window", "document", "HTMLElement", "CSS"] as const).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)
afterAll(() => {
  for (const [key, descriptor] of before) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})
const give = (key: string, value: unknown) =>
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
give("localStorage", { getItem: () => null, setItem() {}, removeItem() {} })
give("window", {
  innerWidth: 1440,
  setTimeout: () => 0,
  addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
})
const { newBlocks } = await import("../src/blocks/block-model.ts")
const { setBlocks } = await import("../src/blocks/block-state.ts")
const { closeItem } = await import("../src/blocks/block-items.tsx")
const { closeBlockTab } = await import("../src/blocks/block-keys.ts")
const { ACTIONS } = await import("../src/keys/prefix.tsx")
const { sessionTabMenu } = await import("../src/rail/row-actions.tsx")
const { closeLeaf } = await import("../src/split/split-actions.tsx")
const { t } = await import("../src/i18n/index.ts")
const { dialog } = await import("../src/ui.ts")
give("document", { activeElement: null, body: null })
give("HTMLElement", class {})
give("CSS", { supports: () => true })

type Confirm = ReactElement<{ title: string; onConfirm: () => Promise<void> }>
const asked = () => (dialog.get() as Confirm | null)?.props
beforeEach(() => dialog.set(null))

function fixture(id: string, kind?: TabStatus["kind"], split?: SplitView) {
  const sent: string[] = []
  const tab = { id: "tab-2", kind: "engine", title: "Codex", ...(split ? { split } : {}) } as TabRow
  const tabStatus = kind ? { "tab-2": { kind, since: 1, alive: true, restored: false, tracked: true } } : undefined
  const task = { id, label: id, kind: "task", ...(tabStatus ? { tabStatus } : {}) } as unknown as TaskRow
  const model = {
    tasks: { get: () => ({ tasks: [task] }) },
    remote: { get: () => [] },
    tabs: { get: () => ({ [id]: [tab] }) },
    selection: { get: () => ({ taskId: id, tabId: "tab-2" }) },
    closeTab: async () => void sent.push("tab.close"),
    refreshTabsNow: async () => {},
    client: {
      request: async (op: string) => {
        sent.push(op)
        return { leaf: "leaf-1", changed: true, split: null }
      },
    },
  } as unknown as AppModel
  return { model, task, tab, sent }
}
type Fixture = ReturnType<typeof fixture>

const WAYS: Readonly<Record<string, (f: Fixture) => void>> = {
  "right-click": ({ model, task, tab }) =>
    sessionTabMenu(model, task, tab, false)
      .find((item) => item.label === t("menu.closeTab"))
      ?.run?.(),
  "the ×": ({ model, task, tab }) => closeItem(model, task, { kind: "term", tab } as BlockItem),
  "the key, in blocks": ({ model, task }) => {
    setBlocks(task.id, newBlocks(["term:tab-2"]), false)
    closeBlockTab(model)
  },
  "the key, without blocks": ({ model }) => ACTIONS.find((action) => action.id === "chat.tab.close")?.run(model),
}

for (const [way, close] of Object.entries(WAYS)) {
  test(`${way} asks before it closes a tab whose agent works or waits for an answer`, async () => {
    for (const kind of ["running", "needs-input", "busy"] as const) {
      const one = fixture(`${way} ${kind}`, kind)
      close(one)
      expect(one.sent).toEqual([])
      expect(asked()?.title).toBe(t("confirm.closeTabTitle", { tab: "Codex" }))
      await asked()?.onConfirm()
      expect(one.sent).toEqual(["tab.close"])
      dialog.set(null)
    }
  })

  test(`${way} closes any other tab at once`, () => {
    for (const kind of ["idle", "unseen", "attention", undefined] as const) {
      const one = fixture(`${way} ${kind}`, kind)
      close(one)
      expect(asked()).toBeUndefined()
      expect(one.sent).toEqual(["tab.close"])
    }
  })
}

test("a pane with the agent in it asks only while the agent works", async () => {
  const split = {
    activeLeafId: "leaf-1",
    root: {
      kind: "split",
      direction: "right",
      children: [
        { kind: "leaf", id: "leaf-1", own: true, title: null },
        { kind: "leaf", id: "leaf-2", own: false, title: null },
      ],
    },
  } as unknown as SplitView
  const idle = fixture("pane idle", "idle", split)
  closeLeaf(idle.model, "pane idle", idle.tab, "leaf-1")
  expect(asked()).toBeUndefined()
  expect(idle.sent).toEqual(["tab.split"])

  const busy = fixture("pane busy", "running", split)
  closeLeaf(busy.model, "pane busy", busy.tab, "leaf-1")
  expect(busy.sent).toEqual([])
  await asked()?.onConfirm()
  expect(busy.sent).toEqual(["tab.split"])
})
