/** @jsxImportSource @opentui/react */

import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { useStatusKeyHintItems } from "../../src/tui-react/component/keyboard-hints"
import { useKV } from "../../src/tui-react/context/kv"
import { useBindings } from "../../src/tui-react/lib/keymap"
import { act, renderComponent } from "./harness"

let previousHome: string | undefined

beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-hint-kv-"))
})

afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})

let footerRenders = 0

async function repeat(n: number, step: () => Promise<unknown>): Promise<void> {
  for (let i = 0; i < n; i++) await step()
}

function Row(props: { n: number }) {
  useBindings(() => ({ enabled: true, bindings: [{ key: "x", id: `row.${props.n}`, cmd: () => {} }] }))
  return <text>{`row ${props.n}`}</text>
}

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
  const kv = useKV()
  useBindings(() => ({
    enabled: true,
    bindings: [{ key: "w", id: "probe.write", cmd: () => kv.set("probe.counter", Date.now()) }],
  }))
  return (
    <Footer>
      <Row n={1} />
      <Row n={2} />
      <Row n={3} />
    </Footer>
  )
}

test("an unrelated kv write does not re-run the hint snapshot", async () => {
  const { frame, mockInput } = await renderComponent(<App />, {
    width: 80,
    height: 10,
    providers: { kv: true, focus: true, dialog: true },
  })
  await act(async () => {})

  footerRenders = 0
  await repeat(10, async () => {
    mockInput.typeText("w")
    await act(async () => {})
  })

  expect(footerRenders).toBeLessThanOrEqual(12)
  expect(await frame()).toContain("hints:")
})
