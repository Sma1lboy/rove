/** @jsxImportSource @opentui/react */

import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { ModPaneView } from "@sma1lboy/rove-daemon/mods/mod-tree.ts"
import { ModsPage } from "../../src/tui-react/component/mods-page"
import { act, renderComponent } from "./harness"

let previousHome: string | undefined
beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-mods-page-"))
})
afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})

const PANE: ModPaneView = {
  plugin: "examples.counter-mod",
  id: "main",
  title: "Counter",
  tree: {
    type: "box",
    direction: "column",
    children: [
      { type: "text", text: "Count: 3", bold: true },
      {
        type: "box",
        direction: "row",
        gap: 2,
        children: [
          { type: "button", key: "inc", label: "+1" },
          { type: "button", key: "dec", label: "-1" },
        ],
      },
      { type: "input", key: "note", placeholder: "Add a note" },
      {
        type: "menu",
        key: "pick",
        label: "Model",
        items: [
          { key: "one", label: "One", checked: true },
          { key: "two", label: "Two", disabled: true },
          { key: "three", label: "Three" },
        ],
        other: { key: "custom", label: "Other…" },
      },
    ],
  },
}

const PANES = createStateCell<readonly ModPaneView[]>([PANE])

async function renderPage() {
  const sent: string[] = []
  let closed = false
  const orchestrator = {
    modPanesSignal: () => PANES,
    pressMod: async (mod: string, pane: string, key: string) => {
      sent.push(`press ${mod}/${pane}/${key}`)
      return { ok: true }
    },
    submitMod: async (mod: string, pane: string, key: string, value: string) => {
      sent.push(`submit ${mod}/${pane}/${key}=${value}`)
      return { ok: true }
    },
  } as unknown as RemoteOrchestrator
  const rendered = await renderComponent(
    <ModsPage
      orchestrator={orchestrator}
      mod="examples.counter-mod"
      focused
      onClose={() => {
        closed = true
      }}
    />,
    {
      width: 80,
      height: 20,
      providers: { dialog: true, kv: true, notifications: true },
    },
  )
  return { ...rendered, sent, closed: () => closed }
}

test("draws a mod's tree and presses the focused button on Enter", async () => {
  const { frame, mockInput, sent } = await renderPage()
  const text = await frame()
  expect(text).toContain("Counter · examples.counter-mod")
  expect(text).toContain("Count: 3")
  expect(text).toMatch(/\[ \+1 \] {2}\[ -1 \]/)

  act(() => mockInput.pressArrow("down"))
  act(() => mockInput.pressEnter())
  expect(sent).toEqual(["press examples.counter-mod/main/dec"])
})

test("typing in a mod field stays in the field, and Enter submits it to the mod", async () => {
  const { frame, mockInput, sent, closed } = await renderPage()
  expect(await frame()).toContain("Add a note")
  act(() => mockInput.pressArrow("down"))
  act(() => mockInput.pressArrow("down"))
  await act(() => mockInput.typeText("quit early"))
  act(() => mockInput.pressEnter())
  expect(closed()).toBe(false)
  expect(sent).toEqual(["submit examples.counter-mod/main/note=quit early"])
  expect(await frame()).not.toContain("quit early")
})

test("a picker keeps focus through dismissal, selection and custom input", async () => {
  const { frame, mockInput, sent, closed } = await renderPage()
  await frame()
  act(() => mockInput.pressArrow("up"))
  act(() => mockInput.pressEnter())
  expect(await frame()).toContain("✓ One")
  await act(async () => {
    mockInput.pressEscape()
    const deadline = Date.now() + 2000
    while ((await frame()).includes("✓ One") && Date.now() < deadline) await Bun.sleep(10)
  })
  expect(closed()).toBe(false)
  expect(await frame()).not.toContain("✓ One")
  act(() => mockInput.pressEnter())
  act(() => mockInput.pressArrow("down"))
  act(() => mockInput.pressEnter())
  expect(sent).toEqual(["press examples.counter-mod/main/three"])
  act(() => mockInput.pressEnter())
  act(() => mockInput.pressArrow("down"))
  act(() => mockInput.pressArrow("down"))
  act(() => mockInput.pressEnter())
  await act(() => mockInput.typeText("custom model"))
  act(() => mockInput.pressEnter())
  expect(sent.at(-1)).toBe("submit examples.counter-mod/main/custom=custom model")
})
