/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { useState } from "react"
import { useStatusKeyHintItems } from "../../src/tui-react/component/keyboard-hints"
import { useBindings } from "../../src/tui-react/lib/keymap"
import { act, renderComponent } from "./harness"

function Row(props: { n: number; focused: boolean }) {
  useBindings(() => ({
    enabled: props.focused,
    bindings: [{ key: "x", id: `row.${props.n}`, cmd: () => {} }],
  }))
  return <text>{`row ${props.n}`}</text>
}

let footerRenders = 0

function Footer(props: { children: React.ReactNode }) {
  footerRenders++
  const items = useStatusKeyHintItems()
  return (
    <box flexDirection="column">
      {props.children}
      <text>{`hints:${items.length}`}</text>
    </box>
  )
}

function App() {
  const [rows, setRows] = useState([1, 2, 3, 4, 5])
  const [focus, setFocus] = useState(1)
  const [tick, setTick] = useState(0)
  useBindings(() => ({
    enabled: true,
    bindings: [
      {
        key: "d",
        id: "probe.del",
        cmd: () => {
          setRows((r) => r.slice(1))
          setFocus((f) => f + 1)
        },
      },
      { key: "t", id: "probe.tick", cmd: () => setTick((n) => n + 1) },
    ],
  }))
  return (
    <Footer>
      <text>{`tick ${tick}`}</text>
      {rows.map((n) => (
        <Row key={n} n={n} focused={n === focus} />
      ))}
    </Footer>
  )
}

async function deleteRows(mockInput: { typeText: (text: string) => void }, count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    mockInput.typeText("d")
    await act(async () => {})
  }
}

test("deleting rows in a burst settles instead of looping", async () => {
  footerRenders = 0
  const { frame, mockInput } = await renderComponent(<App />, { width: 80, height: 12 })
  await act(async () => {})
  const base = footerRenders

  await deleteRows(mockInput, 5)

  expect(footerRenders - base).toBeLessThan(30)
  expect(await frame()).toContain("hints:")
})
