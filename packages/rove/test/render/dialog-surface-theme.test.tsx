/** @jsxImportSource @opentui/react */
import { afterEach, expect, it } from "bun:test"
import { type BoxRenderable, RGBA } from "@opentui/core"
import { useEffect } from "react"
import { setThemeMode, setTransparentBackground, useTheme } from "../../src/tui-react/context/theme"
import { NO_MARKS, RowShell, type TreeRowShared } from "../../src/tui-react/panes/sidebar/tree-row-shell"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { contrastRatio } from "../../src/tui/context/contrast-guard"
import { act, renderComponent } from "./harness"

afterEach(() => {
  setThemeMode("dark")
  setTransparentBackground(true)
})

it("keeps opaque dialog text crisp on mismatched host backgrounds and refreshes on live palette updates", async () => {
  setThemeMode("light")
  setTransparentBackground(true)

  function DialogBody() {
    const { theme } = useTheme()
    return (
      <box paddingLeft={1}>
        <text fg={theme.text} wrapMode="none">
          DIALOG_BODY_TEXT
        </text>
      </box>
    )
  }

  function HostScene() {
    const { theme } = useTheme()
    const dialog = useDialog()
    // biome-ignore lint/correctness/useExhaustiveDependencies: open the dialog once on mount.
    useEffect(() => {
      dialog.replace(() => <DialogBody />)
    }, [])
    return (
      <box flexGrow={1}>
        <text fg={theme.text} wrapMode="none">
          OUTER_CANVAS_TEXT
        </text>
      </box>
    )
  }

  const r = await renderComponent(<HostScene />, {
    width: 100,
    height: 24,
    providers: { theme: true, dialog: true },
  })
  await r.frame()

  act(() => {
    r.renderer.emit("palette", { defaultBackground: "#141413" })
  })
  await r.frame()

  const darkHostSpans = (await r.spans()).lines.flatMap((line) => line.spans)
  const dialogSpan = darkHostSpans.find((span) => span.text.includes("DIALOG_BODY_TEXT"))
  const outerDarkSpan = darkHostSpans.find((span) => span.text.includes("OUTER_CANVAS_TEXT"))
  expect(dialogSpan).toBeDefined()
  expect(outerDarkSpan).toBeDefined()
  expect(contrastRatio(dialogSpan!.fg, dialogSpan!.bg)).toBeGreaterThanOrEqual(4.5)
  expect(contrastRatio(outerDarkSpan!.fg, RGBA.fromHex("#141413"))).toBeGreaterThanOrEqual(4.5)

  act(() => {
    r.renderer.emit("palette", { defaultBackground: "#faf9f5" })
  })
  await r.frame()

  const lightHostSpans = (await r.spans()).lines.flatMap((line) => line.spans)
  const outerLightSpan = lightHostSpans.find((span) => span.text.includes("OUTER_CANVAS_TEXT"))
  expect(outerLightSpan).toBeDefined()
  expect(contrastRatio(outerLightSpan!.fg, RGBA.fromHex("#faf9f5"))).toBeGreaterThanOrEqual(4.5)
})

it("clears RowShell hover fill when the pointer sweeps across sibling rows", async () => {
  setThemeMode("light")
  setTransparentBackground(true)

  const rowEls = new Map<number, BoxRenderable>()
  const shared: TreeRowShared = {
    width: 30,
    rowEls,
    onPress: () => {},
    branchTick: 0,
    twoLine: true,
  }

  const r = await renderComponent(
    <box width={30} height={10} flexDirection="column">
      <RowShell rowId="a" flatIndex={0} shared={shared} marks={NO_MARKS} twoLine>
        <box flexDirection="column" flexGrow={1}>
          <text wrapMode="none">Row Alpha</text>
          <text wrapMode="none">idle</text>
        </box>
      </RowShell>
      <RowShell rowId="b" flatIndex={1} shared={shared} marks={NO_MARKS} twoLine>
        <box flexDirection="column" flexGrow={1}>
          <text wrapMode="none">Row Beta</text>
          <text wrapMode="none">idle</text>
        </box>
      </RowShell>
    </box>,
    { width: 40, height: 10, providers: { theme: true } },
  )
  await r.frame()

  const rowA = rowEls.get(0)
  const rowB = rowEls.get(1)
  expect(rowA).toBeDefined()
  expect(rowB).toBeDefined()

  act(() => {
    r.mockMouse.moveTo(4, 0)
  })
  expect(rowA!.backgroundColor.a).toBe(1)

  act(() => {
    r.mockMouse.moveTo(4, 2)
  })
  await r.frame()
  expect(rowA!.backgroundColor.a).toBe(0)
  expect(rowB!.backgroundColor.a).toBe(1)

  act(() => {
    r.mockMouse.moveTo(35, 8)
  })
  await r.frame()
  expect(rowA!.backgroundColor.a).toBe(0)
  expect(rowB!.backgroundColor.a).toBe(0)
})
