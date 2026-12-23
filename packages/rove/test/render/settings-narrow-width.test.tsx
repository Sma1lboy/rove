/** @jsxImportSource @opentui/react */

import { afterAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { useKV } from "../../src/tui-react/context/kv"
import { renderComponent } from "./harness"

const savedHome = process.env.ROVE_HOME_DIR
afterAll(() => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
})

function Driver() {
  const kv = useKV()
  return <SettingsDialog kv={kv} onClose={() => {}} />
}

async function generalAt(width: number): Promise<string> {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-narrow-"))
  const { frame } = await renderComponent(<Driver />, { width, height: 120, providers: { kv: true, dialog: true } })
  return await frame()
}

test("at 46 columns the label renders whole instead of being cut mid-word", async () => {
  const text = await generalAt(46)
  expect(text).toContain("Show keyboard hints")
})

test("at 80 columns a row's value is never cut by the hint beside it", async () => {
  expect(await generalAt(80)).toMatch(/< default [^\n]*>/)
})
