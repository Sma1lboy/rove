/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { EngineProfilesDialogView } from "../../src/tui-react/component/engine-profiles-dialog"
import { act, renderComponent } from "./harness"

test("the profiles dialog only offers the action the row under the cursor answers", async () => {
  const { frame, mockInput } = await renderComponent(
    <EngineProfilesDialogView
      engineName="Claude"
      profiles={[{ name: "work" }]}
      onSubmit={() => {}}
      onCancel={() => {}}
    />,
    { width: 80, height: 30, providers: { dialog: true } },
  )
  await frame()
  expect(await frame()).toContain("x remove")
  expect(await frame()).not.toContain("enter add")
  await act(async () => {
    mockInput.pressArrow("down")
  })
  expect(await frame()).toContain("enter add")
  expect(await frame()).not.toContain("x remove")
})
