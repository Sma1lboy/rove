/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { act } from "react"
import { type GateAnswerInput, GateDecisionDialogView } from "../../src/tui-react/component/gate-decision-dialog"
import { renderComponent } from "./harness"

const gate = { id: "g-1", question: "Ship it?", options: [{ key: "a", label: "Pick a" }] }

test("the row under the options skips the question, and a permission question has no such row", async () => {
  const given: GateAnswerInput[] = []
  const show = (held: boolean) =>
    renderComponent(
      <GateDecisionDialogView
        gate={{ ...gate, held }}
        taskTitle="Task"
        onSubmit={(answer) => given.push(answer)}
        onCancel={() => {}}
      />,
      { width: 80, height: 24, providers: { dialog: true } },
    )
  const r = await show(false)
  expect(await r.frame()).toContain("Skip")
  await act(async () => r.mockInput.pressArrow("down"))
  await act(async () => r.mockInput.pressEnter())
  expect(given).toEqual([{ skip: true }])
  expect(await (await show(true)).frame()).not.toContain("Skip")
})
