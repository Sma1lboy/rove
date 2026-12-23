/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { useState } from "react"
import { type FocusContextValue, useFocus } from "../../src/tui-react/context/focus"
import { useKV } from "../../src/tui-react/context/kv"
import { type FilesPane, useFilesPane } from "../../src/tui-react/workspace/hooks/use-files-pane"
import { act, isolateHome, renderComponent } from "./harness"

isolateHome()

test("asking for Files in a window too narrow for it says so and leaves it closed; only shrinking the window says nothing", async () => {
  let said = 0
  let files: FilesPane | undefined
  let focus: FocusContextValue | undefined
  function Probe(props: { narrow: boolean }) {
    focus = useFocus()
    files = useFilesPane({ kv: useKV(), focus, narrow: props.narrow, onTooNarrow: () => said++ })
    return <text>{files.open ? "open" : "closed"}</text>
  }
  const narrow = await renderComponent(<Probe narrow />, { providers: { kv: true, focus: true } })
  act(() => files?.toggle())
  expect(said).toBe(1)
  expect(await narrow.frame()).toContain("closed")
  act(() => focus?.setFocused("files"))
  expect(said).toBe(2)

  let setNarrow: (narrow: boolean) => void = () => {}
  function Shrinking() {
    const [isNarrow, set] = useState(false)
    setNarrow = set
    return <Probe narrow={isNarrow} />
  }
  const wide = await renderComponent(<Shrinking />, { providers: { kv: true, focus: true } })
  act(() => files?.toggle())
  expect(said).toBe(2)
  expect(await wide.frame()).toContain("open")

  act(() => focus?.setFocused("files"))
  act(() => setNarrow(true))
  expect(said).toBe(2)
})
