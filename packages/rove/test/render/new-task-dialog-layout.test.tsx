/** @jsxImportSource @opentui/react */
import { expect, test } from "bun:test"
import { BoxRenderable, type Renderable, ScrollBoxRenderable } from "@opentui/core"
import { useEffect, useRef } from "react"
import { NewTaskDialogView } from "../../src/tui-react/component/new-task-dialog/dialog"
import { useNewTaskViewModel } from "../../src/tui-react/component/new-task-dialog/view-model"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { type DialogTab, type Field, nextField } from "../../src/tui/component/new-task-dialog/state"
import { type RenderHandle, act, isolateHome, renderComponent, settle } from "./harness"

isolateHome()

const ENGINES = ["claude", "codex", "kimi", "claudex --dangerously-skip-permissions", "opencode"]

function OpenDialog() {
  const dialog = useDialog()
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    dialog.replace(() => (
      <NewTaskDialogView
        defaultRepo={process.cwd()}
        savedRepos={[]}
        defaultCloneParent="/tmp/rove-layout-no-such-parent"
        availableVendors={ENGINES}
        discoverAdoptable={async () =>
          Array.from({ length: 15 }, (_, i) => ({
            path: `/tmp/layout-adopt/${i}`,
            branch: `feature/layout-${i}`,
            head: "abcdef",
            dirty: false,
            roveManaged: false,
            lastActivityMs: 0,
          }))
        }
        onSubmit={() => {}}
        onCancel={() => {}}
      />
    ))
  }, [dialog.replace])
  return <text>{Array.from({ length: 60 }, () => "BACKGROUND ".repeat(20)).join("\n")}</text>
}

async function mount(width: number, height: number) {
  const handle = await renderComponent(<OpenDialog />, { width, height, providers: { kv: true, dialog: true } })
  await settle()
  return handle
}

async function tabUntil(handle: RenderHandle, marker: string, max = 12): Promise<string> {
  let frame = await handle.frame()
  for (let i = 0; i < max && !frame.includes(marker); i++) {
    await press(handle, "tab")
    frame = await handle.frame()
  }
  return frame
}

async function tabToEnd(handle: RenderHandle, max = 12): Promise<string> {
  let frame = await handle.frame()
  for (let i = 0; i < max; i++) {
    await press(handle, "tab")
    frame = await handle.frame()
    if (/\[ Create \]/.test(frame) && !/↓ \d+ more rows/.test(frame)) return frame
  }
  return frame
}

function descendants(root: Renderable): Renderable[] {
  return root.getChildren().flatMap((child) => [child, ...descendants(child)])
}

async function press(handle: RenderHandle, key: "right" | "tab" | "down") {
  act(() => {
    if (key === "tab") handle.mockInput.pressTab()
    else if (key === "right") handle.mockInput.pressKey("]", { ctrl: true })
    else handle.mockInput.pressArrow(key)
  })
  await settle()
}

async function pressAll(handle: RenderHandle, keys: readonly ("right" | "tab" | "down")[]) {
  for (const key of keys) await press(handle, key)
}

async function tabToCloneField(handle: RenderHandle, target: Field) {
  let field: Field = "cloneUrl"
  let stops = 0
  do {
    field = nextField(field, "clone", { modelVisible: true, effortVisible: true })
    stops++
  } while (field !== target)
  await pressAll(handle, Array(stops).fill("tab"))
}

function borderedBoxes(handle: RenderHandle): BoxRenderable[] {
  return descendants(handle.renderer.root).filter(
    (node): node is BoxRenderable => node instanceof BoxRenderable && !!node.border,
  )
}

function scrollBox(handle: RenderHandle): ScrollBoxRenderable | undefined {
  return descendants(handle.renderer.root).find(
    (node): node is ScrollBoxRenderable => node instanceof ScrollBoxRenderable,
  )
}

test("200x60: wrapped engines and inputs keep full borders above the footer", async () => {
  const h = await mount(200, 60)
  await press(h, "right")
  await tabUntil(h, "FROM URL")
  await act(async () => h.mockInput.typeText("https://github.com/Sma1lboy/mc-rpg.git"))
  await h.frame()
  const boxes = borderedBoxes(h)
  expect(boxes.length).toBeGreaterThan(6)
  expect(new Set(boxes.map((box) => box.height))).toEqual(new Set([3]))
  const rows = [...new Set(boxes.map((box) => box.y))].sort((a, b) => a - b)
  const gaps = rows.slice(1).map((row, i) => row - rows[i]!)
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3)
  await pressAll(h, ["tab", "tab", "tab"])
  const frame = await h.frame()
  const lines = frame.split("\n")
  const footer = lines.findIndex((line) => line.includes("enter next field"))
  expect(lines.slice(footer).join("\n"), "a well is drawn on or below the footer's row").not.toMatch(/[╭╮╰╯│─]/)
  expect(frame).toContain("[ Create ]")
  const first = lines.findIndex((line) => line.includes("New session"))
  const left = lines[first]!.indexOf("New session") - 2
  const modal = lines.slice(first, footer + 3).map((line) => line.slice(left, left + 80))
  expect(modal.join("\n")).not.toContain("BACKGROUND")
  act(() => h.destroy())
})

test.each([
  {
    mode: "adopt",
    toTab: ["right", "right"],
    landmark: "FILTER",
    inTab: Array(14).fill("down"),
    shown: "▸ [ ] feature/layout-14",
  },
] as const)("$mode: wrapped chips and picker rows stay inside the modal", async ({ toTab, landmark, inTab, shown }) => {
  const h = await mount(120, 64)
  await pressAll(h, toTab)
  await tabUntil(h, landmark)
  await pressAll(h, inTab)
  const frame = await h.frame()
  expect(frame).toContain(shown)
  expect(frame).toContain("New session")
  expect(frame).toContain("[ Create ]")
  expect(new Set(borderedBoxes(h).map((box) => box.height))).toEqual(new Set([3]))
  const scroll = scrollBox(h)
  expect(scroll).toBeDefined()
  const footer = frame.split("\n").findIndex((line) => /enter (next field|create|select)/.test(line))
  expect(footer).toBeGreaterThan(scroll!.y + scroll!.height)
  act(() => h.destroy())
})

test("a focused last field remains visible after narrowing and shortening the terminal", async () => {
  const h = await mount(200, 72)
  await press(h, "right")
  await tabToCloneField(h, "cloneBaseRef")
  act(() => h.resize(64, 40))
  await settle()
  let frame = await h.frame()
  expect(frame).toContain("BASE BRANCH")
  expect(frame).toContain("[ Create ]")
  const boxes = borderedBoxes(h)
  expect(new Set(boxes.map((box) => box.height))).toEqual(new Set([3]))
  expect(Math.max(...boxes.map((box) => box.x + box.width))).toBeLessThanOrEqual(63)
  act(() => h.resize(120, 24))
  await settle()
  frame = await h.frame()
  expect(frame).toContain("BASE BRANCH")
  expect(frame).toContain("[ Create ]")
  expect(frame).not.toContain("╭")
  act(() => h.destroy())
})

async function compactForm(width: number, height: number) {
  const h = await mount(width, height)
  await press(h, "right")
  await act(async () => h.mockInput.typeText("https://github.com/Sma1lboy/mc-rpg.git"))
  const frame = await h.frame()
  const lines = frame.split("\n")
  const create = lines.findIndex((line) => line.includes("[ Create ]"))
  const legendEnd = lines.findLastIndex((line, index) => index < create && /\bcancel\b/.test(line))
  return { h, frame, scroll: scrollBox(h)!, create, legendEnd }
}

test("153x34: footer spacing leaves the parent well intact and the scroll hints tell the truth", async () => {
  const { h, frame, scroll, create, legendEnd } = await compactForm(153, 34)
  expect(create).toBe(legendEnd + 1)
  const visible = borderedBoxes(h).filter((w) => w.y + w.height <= scroll.viewport.y + scroll.viewport.height)
  const parent = visible.at(-1)!
  expect(parent.height).toBe(3)
  expect(parent.y + parent.height).toBeLessThanOrEqual(scroll.viewport.y + scroll.viewport.height)
  expect(/↓ \d+ more rows/.test(frame)).toBe(scroll.scrollHeight > scroll.viewport.height)
  expect(await tabToEnd(h)).toMatch(/↑ \d+ more rows|\[ Create \]/)
  act(() => h.destroy())
})

test("200x33: the compact form keeps the footer glued above Create, with a scroll hint only on overflow", async () => {
  const { h, frame, scroll, create, legendEnd } = await compactForm(200, 33)
  expect(create).toBe(legendEnd + 1)
  expect(/↓ \d+ more rows/.test(frame)).toBe(scroll.scrollHeight > scroll.viewport.height)
  act(() => h.destroy())
})

function FocusWalk(props: { tab: DialogTab; onDone: (seen: readonly Field[]) => void }) {
  const vm = useNewTaskViewModel({
    defaultRepo: "/tmp/repo",
    savedRepos: [],
    defaultCloneParent: "/tmp",
    availableVendors: ENGINES,
    discoverAdoptable: async () => [],
    onSubmit: () => {},
    onCancel: () => {},
  })
  const ran = useRef(false)
  useEffect(() => {
    if (ran.current) return
    ran.current = true
    const seen: Field[] = []
    let field: Field = "prompt"
    for (let i = 0; i < 24 && !seen.includes(field); i++) {
      seen.push(field)
      field = vm.advanceFieldFor(field, props.tab)
    }
    props.onDone(seen)
  }, [vm, props.tab, props.onDone])
  return <text>walk</text>
}

test.each(["existing", "clone", "adopt"] as const)(
  "%s: Tab stops only on rows the dialog renders: engine, model and declared effort yes, depth never",
  async (tab) => {
    let seen: readonly Field[] = []
    await renderComponent(
      <FocusWalk
        tab={tab}
        onDone={(s) => {
          seen = s
        }}
      />,
      {
        width: 100,
        height: 40,
        providers: { kv: true, dialog: true },
      },
    )
    await settle()
    expect([...seen], "Tab stops on the depth row, which this dialog does not render").not.toContain("tier")
    expect([...seen], "Tab no longer reaches the effort row").toContain("effort")
    expect([...seen], "Tab no longer reaches the model row").toContain("model")
    expect([...seen], "Tab no longer reaches the engine row").toContain("engine")
  },
)
