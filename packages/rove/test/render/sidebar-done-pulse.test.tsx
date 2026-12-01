/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { useState } from "react"
import { useDonePulse } from "../../src/tui-react/panes/sidebar/row-cards"
import { DONE_PULSE_MS } from "../../src/tui/panes/sidebar/row-view"
import { act, renderComponent, waitForFrameText } from "./harness"

function Probe(props: { readonly initial: number | undefined; readonly bind: (set: Setter) => void }) {
  const [stamp, setStamp] = useState<number | undefined>(props.initial)
  props.bind(setStamp)
  const pulsing = useDonePulse(stamp)
  return <text>{pulsing ? "PULSE" : "rest"}</text>
}

type Setter = (next: number | undefined) => void

async function probe(initial: number | undefined) {
  let set: Setter = () => {}
  const bind = (fn: Setter): void => {
    set = fn
  }
  const handle = await renderComponent(<Probe initial={initial} bind={bind} />, {
    width: 20,
    height: 3,
  })
  return { ...handle, set: (next: number | undefined) => act(() => set(next)) }
}

test("a completion already present at mount does NOT flash", async () => {
  const { frame } = await probe(1000)
  expect(await frame()).toContain("rest")
})

test("a NEW completion flashes, then settles on its own", async () => {
  const { frame, set } = await probe(undefined)
  expect(await frame()).toContain("rest")

  set(2000)
  expect(await frame()).toContain("PULSE")

  await waitForFrameText(frame, "rest", { timeoutMs: DONE_PULSE_MS + 2000 })
})

test("the SAME completion re-rendered does not re-arm the flash", async () => {
  const { frame, set } = await probe(undefined)
  set(3000)
  expect(await frame()).toContain("PULSE")
  await waitForFrameText(frame, "rest", { timeoutMs: DONE_PULSE_MS + 2000 })

  set(3000)
  expect(await frame()).toContain("rest")
})

test("losing the completion (a new turn started) clears the flash immediately", async () => {
  const { frame, set } = await probe(undefined)
  set(6000)
  expect(await frame()).toContain("PULSE")

  set(undefined)
  expect(await frame()).toContain("rest")
})
