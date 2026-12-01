/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { TextAttributes } from "@opentui/core"
import { BranchPickerDialogView } from "../../src/tui-react/component/branch-picker-dialog"
import { BUNDLED_THEMES, DEFAULT_THEME, applyDisplayOverlay, resolveTheme } from "../../src/tui/context/theme-core"
import { renderComponent } from "./harness"

const theme = applyDisplayOverlay(resolveTheme(BUNDLED_THEMES[DEFAULT_THEME], "dark"), "primary", true)

test("the branch field wears the shared dialog label and well", async () => {
  const { frame, spans } = await renderComponent(
    <BranchPickerDialogView currentBranch="feat/a" repo="/x/rove" onSubmit={() => {}} onCancel={() => {}} />,
    { width: 70, height: 36, providers: { dialog: true } },
  )
  const label = (await spans()).lines.flatMap((line) => line.spans).find((span) => span.text.trim() === "branch")
  expect(label).toBeDefined()
  expect(label?.fg?.toInts()).toEqual(theme.primary.toInts())
  expect((label?.attributes ?? 0) & TextAttributes.UNDERLINE).toBe(TextAttributes.UNDERLINE)
  expect(await frame()).toContain("╭")
})
