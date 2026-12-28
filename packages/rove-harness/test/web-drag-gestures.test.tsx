// @vitest-environment jsdom
import { PickerMenu, pickerOptionId } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { ResizeGrip } from "@sma1lboy/rove-ui/resize-grip.tsx"
import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test } from "vitest"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
Element.prototype.scrollIntoView = () => {}
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
})

const mount = async (node: React.ReactNode) => {
  root = createRoot(container)
  await act(async () => root?.render(node))
}
const frame = () => new Promise((done) => requestAnimationFrame(done))
const pointer = async (el: Element, type: string, x: number, y: number, pointerType = "mouse") =>
  act(async () => {
    const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1 }
    el.dispatchEvent(new PointerEvent(type, { ...init, pointerId: 1, pointerType, isPrimary: true }))
    await frame()
  })
const key = async (el: Element, k: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))
  })

test("a resize grip tells a press from a drag, puts a drag back on Escape, and steps with the arrow keys", async () => {
  const seen: string[] = []
  await mount(
    <ResizeGrip
      edge="right"
      title="Resize"
      onResize={(dx) => seen.push(`move ${dx}`)}
      onResizeEnd={(how) => seen.push(how)}
      onNudge={(dx) => seen.push(`step ${dx}`)}
    />,
  )
  const grip = container.querySelector('[role="separator"]')!
  expect(grip.getAttribute("aria-label")).toBe("Resize")

  await pointer(grip, "pointerdown", 100, 0)
  await pointer(document, "pointermove", 101, 0)
  await pointer(document, "pointerup", 101, 0)
  expect(seen.splice(0)).toEqual(["press"])

  await pointer(grip, "pointerdown", 100, 0)
  await pointer(document, "pointermove", 140, 0)
  await pointer(document, "pointerup", 140, 0)
  expect(seen.splice(0)).toEqual(["move 40", "drop"])

  await pointer(grip, "pointerdown", 100, 0)
  await pointer(document, "pointermove", 60, 0)
  await key(document.body, "Escape")
  expect(seen.splice(0)).toEqual(["move -40", "cancel"])

  await key(grip, "ArrowLeft")
  expect(seen.splice(0)).toEqual(["step -16"])
})

test("a grip on a bottom edge follows up and down, and holds the pointer from the press on", async () => {
  const seen: string[] = []
  await mount(
    <ResizeGrip edge="bottom" title="Resize" onResize={(dy) => seen.push(`move ${dy}`)} onNudge={(dy) => seen.push(`step ${dy}`)} />,
  )
  const grip = container.querySelector('[role="separator"]')!
  Object.assign(grip, { setPointerCapture: (id: number) => seen.push(`hold ${id}`) })
  await pointer(grip, "pointerdown", 0, 100)
  expect(seen.splice(0)).toEqual(["hold 1"])
  await pointer(document, "pointermove", 0, 60)
  await pointer(document, "pointerup", 0, 60)
  expect(seen.splice(0)).toContain("move -40")
  await key(grip, "ArrowUp")
  await key(grip, "ArrowLeft")
  expect(seen.splice(0)).toEqual(["step -16"])
})

test("keys on a focused grip stay off the list around it, except Tab, Escape and shortcut chords", async () => {
  const outer: string[] = []
  await mount(
    <div onKeyDown={(e) => outer.push(e.metaKey ? `meta+${e.key}` : e.key)}>
      <ResizeGrip edge="right" title="Resize" onNudge={() => {}} />
    </div>,
  )
  const grip = container.querySelector('[role="separator"]')!
  for (const k of ["Enter", " ", "j", "ArrowDown", "ArrowRight", "Tab", "Escape"]) await key(grip, k)
  await act(async () => {
    grip.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true, cancelable: true }))
  })
  expect(outer).toEqual(["Tab", "Escape", "meta+k"])
})

test("a finger swiping a row past 120px runs its action; a scroll or a short swipe does not", async () => {
  let ran = 0
  await mount(
    <SwipeRow left={{ label: "Archive", tone: "danger", run: () => ran++ }}>
      <button type="button">row</button>
    </SwipeRow>,
  )
  const row = container.querySelector("button")!
  const swipe = async (dx: number, dy: number) => {
    await pointer(row, "pointerdown", 200, 200, "touch")
    await pointer(document, "pointermove", 200 + dx / 4, 200 + dy / 4, "touch")
    await pointer(document, "pointermove", 200 + dx, 200 + dy, "touch")
    await pointer(document, "pointerup", 200 + dx, 200 + dy, "touch")
  }
  await swipe(-60, 0)
  expect(ran).toBe(0)
  await swipe(-160, -120)
  expect(ran).toBe(0)
  await swipe(-160, 4)
  expect(ran).toBe(1)
})

test("the composer's picker marks the highlighted row with the id the text field points at", async () => {
  const rows = ["a", "b"].map((name) => ({ key: name, name, note: "", session: false }))
  await mount(<PickerMenu id="pick" rows={rows} at={1} empty="none" onHover={() => {}} onPick={() => {}} />)
  const active = document.getElementById(pickerOptionId("pick", 1))
  expect(active?.textContent).toBe("b")
  expect(active?.hasAttribute("data-on")).toBe(true)
  expect(active?.parentElement?.parentElement?.id).toBe("pick")
})
