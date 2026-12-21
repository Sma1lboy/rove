/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import { isNarrowWidth, setNarrowBreakpoint } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { useKV } from "../../src/tui-react/context/kv"
import { NarrowLayoutSync } from "../../src/tui-react/lib/narrow-layout-sync"
import { useTerminalSize } from "../../src/tui-react/lib/use-terminal-size"
import { act, isolateHome, renderComponent } from "./harness"

isolateHome()
afterEach(() => setNarrowBreakpoint(undefined))

function NarrowProbe() {
  const dims = useTerminalSize()
  return <text>{isNarrowWidth(dims.width) ? "layout:narrow" : "layout:wide"}</text>
}

test("narrow flag flips live on resize across the breakpoint", async () => {
  const { frame, resize } = await renderComponent(<NarrowProbe />, { width: 80, height: 24 })
  expect(await frame()).toContain("layout:wide")

  await act(async () => {
    resize(46, 70)
  })
  expect(await frame()).toContain("layout:narrow")

  await act(async () => {
    resize(70, 24)
  })
  expect(await frame()).toContain("layout:wide")
})

test("changing layout.narrowBelow switches the layout without a resize", async () => {
  let kv: ReturnType<typeof useKV> | null = null
  function Probe() {
    kv = useKV()
    return <NarrowProbe />
  }
  const { frame } = await renderComponent(
    <>
      <NarrowLayoutSync />
      <Probe />
    </>,
    { width: 100, height: 24, providers: { kv: true } },
  )
  expect(await frame()).toContain("layout:wide")

  await act(async () => {
    kv?.set("layout.narrowBelow", 120)
  })
  expect(await frame()).toContain("layout:narrow")

  await act(async () => {
    kv?.set("layout.narrowBelow", 0)
  })
  expect(await frame()).toContain("layout:wide")
})
