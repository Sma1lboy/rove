/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { ENGINE_PROTOCOLS } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { EngineProtocolPickerDialogView } from "../../src/tui-react/component/engine-protocol-picker-dialog"
import { act, isolateHome, renderComponent, settle } from "./harness"

isolateHome()

const NOOP = (): void => {}

async function mount(onSubmit: (protocol: string) => void) {
  const handle = await renderComponent(
    <EngineProtocolPickerDialogView engineId="aider" onSubmit={onSubmit} onCancel={NOOP} />,
    { width: 80, height: 20, providers: { kv: true, dialog: true } },
  )
  return handle
}

function pressDown(mockInput: Awaited<ReturnType<typeof mount>>["mockInput"], n: number): void {
  act(() => {
    for (let i = 0; i < n; i++) mockInput.pressArrow("down")
  })
}

test("enter commits the row under the cursor", async () => {
  const picked: string[] = []
  const { mockInput } = await mount((p) => picked.push(p))
  act(() => mockInput.pressArrow("down"))
  await settle()
  act(() => mockInput.pressEnter())
  await settle()
  expect(picked).toEqual([ENGINE_PROTOCOLS[1] as string])
})

test("the None row resolves to the empty string, not a protocol name", async () => {
  const picked: string[] = []
  const { mockInput } = await mount((p) => picked.push(p))
  pressDown(mockInput, ENGINE_PROTOCOLS.length + 2)
  await settle()
  act(() => mockInput.pressEnter())
  await settle()
  expect(picked).toEqual([""])
})
