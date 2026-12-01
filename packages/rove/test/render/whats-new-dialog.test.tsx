/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import { currentLang, setLocaleLang } from "@sma1lboy/rove-core/i18n/index.ts"
import type { ReleaseNotesRangeItem } from "@sma1lboy/rove-core/version.ts"
import { useState } from "react"
import { WhatsNewDialogView, useWhatsNewDialog } from "../../src/tui-react/component/whats-new-dialog"
import { act, renderComponent, waitForFrameText } from "./harness"

const restore = currentLang()
afterEach(() => setLocaleLang(restore))

const NOTES: ReleaseNotesRangeItem[] = [
  {
    version: "0.9.205",
    url: "https://github.com/Sma1lboy/rove/releases/tag/v0.9.205",
    body: "- point the logo manifest at the renamed repo root",
  },
]

const BODY_TIMEOUT = { timeoutMs: 3_000 }

async function pressArrow(input: { pressArrow: (dir: "up" | "down") => void }, dir: "up" | "down", times: number) {
  for (let i = 0; i < times; i++) await act(async () => input.pressArrow(dir))
}

test("Chinese chrome translates the dialog, not the published note body", async () => {
  setLocaleLang("zh")
  const { frame } = await renderComponent(
    <WhatsNewDialogView from="0.9.200" onClose={() => {}} fetchNotes={async () => NOTES} />,
    { width: 80, height: 24 },
  )
  const text = await waitForFrameText(frame, "renamed repo root", BODY_TIMEOUT)
  expect(text).toContain("更新内容")
  expect(text).toContain("v0.9.200")
  expect(text).toContain("继续")
})

test("an unreachable GitHub states the failure and still offers the URL", async () => {
  setLocaleLang("en")
  const { frame } = await renderComponent(
    <WhatsNewDialogView from="0.9.200" onClose={() => {}} fetchNotes={async () => []} />,
    { width: 80, height: 24 },
  )
  const text = await waitForFrameText(frame, "Could not load the release notes", BODY_TIMEOUT)
  expect(text).toContain("releases/tag/v")
})

test("q closes without waiting for the fetch", async () => {
  setLocaleLang("en")
  let closed = false
  const { frame, mockInput } = await renderComponent(
    <WhatsNewDialogView
      from="0.9.200"
      onClose={() => {
        closed = true
      }}
      fetchNotes={() => new Promise(() => [])}
    />,
    { width: 80, height: 24 },
  )
  expect(await frame()).toContain("Loading release notes")
  await act(async () => mockInput.typeText("q"))
  expect(closed).toBe(true)
})

function longRange(): ReleaseNotesRangeItem[] {
  return Array.from({ length: 6 }, (_, i) => ({
    version: `0.9.2${String(i).padStart(2, "0")}`,
    url: `https://github.com/Sma1lboy/rove/releases/tag/v0.9.2${i}`,
    body: `- change ${i} alpha\n- change ${i} beta\n- change ${i} gamma\n- LAST-LINE-${i}`,
  }))
}

test("scrolling back up returns to the first release", async () => {
  setLocaleLang("en")
  const { frame, mockInput } = await renderComponent(
    <WhatsNewDialogView from="0.9.200" onClose={() => {}} fetchNotes={async () => longRange()} />,
    { width: 80, height: 24 },
  )
  await waitForFrameText(frame, "LAST-LINE-0", BODY_TIMEOUT)
  await pressArrow(mockInput, "down", 25)
  await waitForFrameText(frame, "LAST-LINE-5", BODY_TIMEOUT)
  expect(await frame()).not.toContain("LAST-LINE-0")
  await pressArrow(mockInput, "up", 25)
  await waitForFrameText(frame, "LAST-LINE-0", BODY_TIMEOUT)
})

test("the host hands What's New to the dialog stack, and clears its state on dismiss", async () => {
  setLocaleLang("en")
  let closedCount = 0
  const onClosed = () => {
    closedCount++
  }
  function Harness() {
    useWhatsNewDialog("0.9.200", onClosed, async () => NOTES)
    return <text>workspace</text>
  }
  const { frame, mockInput } = await renderComponent(<Harness />, {
    width: 80,
    height: 24,
    providers: { dialog: true },
  })
  const open = await waitForFrameText(frame, "WHAT'S NEW", BODY_TIMEOUT)
  expect(open).toContain("workspace")
  await act(async () => mockInput.typeText("q"))
  expect(await frame()).not.toContain("WHAT'S NEW")
  expect(closedCount).toBe(1)
})

test("it opens once — a re-render does not put it back", async () => {
  setLocaleLang("en")
  let rerender = (): void => {}
  function Harness() {
    const [, bump] = useState(0)
    rerender = () => bump((n) => n + 1)
    useWhatsNewDialog(
      "0.9.200",
      () => {},
      async () => NOTES,
    )
    return <text>workspace</text>
  }
  const { frame, mockInput } = await renderComponent(<Harness />, {
    width: 80,
    height: 24,
    providers: { dialog: true },
  })
  await waitForFrameText(frame, "WHAT'S NEW", BODY_TIMEOUT)
  await act(async () => rerender())
  await act(async () => mockInput.typeText("q"))
  await act(async () => rerender())
  expect(await frame()).not.toContain("WHAT'S NEW")
})

test("the TUI's own entries come first; other clients' fold under one line that expands", async () => {
  setLocaleLang("en")
  const body = [
    "### Patch Changes",
    "",
    "- [#2](https://github.com/Sma1lboy/rove/pull/2) **web · ios** Phone glass for the web.",
    "",
    "- [#1](https://github.com/Sma1lboy/rove/pull/1) **tui** Files search in the TUI.",
    "",
    "- [#3](https://github.com/Sma1lboy/rove/pull/3) Untagged change.",
  ].join("\n")
  const { frame, mockMouse } = await renderComponent(
    <WhatsNewDialogView from="0.9.200" onClose={() => {}} fetchNotes={async () => [{ ...NOTES[0]!, body }]} />,
    { width: 100, height: 30 },
  )
  const text = await waitForFrameText(frame, "Untagged change.", BODY_TIMEOUT)
  expect(text).toContain("Terminal (TUI) (1)")
  expect(text).toContain("Other (1)")
  expect(text).toContain("Files search in the TUI.")
  expect(text).toContain("Untagged change.")
  expect(text).not.toContain("Patch Changes")
  expect(text).not.toContain("Phone glass")
  const fold = text.split("\n").findIndex((l) => l.includes("for other clients"))
  expect(fold).toBeGreaterThan(text.split("\n").findIndex((l) => l.includes("Untagged change.")))
  await act(async () => mockMouse.click(text.split("\n")[fold]!.indexOf("▸"), fold))
  const expanded = await waitForFrameText(frame, "Phone glass for the web.", BODY_TIMEOUT)
  expect(expanded).toContain("▾")
  expect(expanded).toContain("Phone & iPhone app (1)")
})
