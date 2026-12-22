/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type KVContext, useKV } from "../../src/tui-react/context/kv"
import { act, renderComponent } from "./harness"

const homes = [0, 1].map(() => mkdtempSync(join(tmpdir(), "rove-kv-flush-")))
const state = (home: string) => join(home, ".config", "rove", "state.json")

test("a kv write still waiting when a test ends", async () => {
  process.env.ROVE_HOME_DIR = homes[0]
  let kv: KVContext | undefined
  function Writer() {
    kv = useKV()
    return <text>writer</text>
  }
  await renderComponent(<Writer />, { width: 20, height: 3, providers: { kv: true } })
  act(() => kv?.set("late", 1))
  expect(existsSync(state(homes[0]!))).toBe(false)
})

test("lands in that test's home, not in the next one's", async () => {
  process.env.ROVE_HOME_DIR = homes[1]
  await Bun.sleep(300)
  expect(existsSync(state(homes[1]!))).toBe(false)
  expect(JSON.parse(readFileSync(state(homes[0]!), "utf8"))).toMatchObject({ late: 1 })
})
