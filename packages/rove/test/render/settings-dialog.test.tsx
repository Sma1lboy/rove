/** @jsxImportSource @opentui/react */

import { afterAll, beforeAll, describe, expect, it, spyOn } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PREFIX_TAP_PRESENTATION_KEY } from "@sma1lboy/rove-client/keys/prefix-tap-presentation.ts"
import { devRows, rowIndex } from "@sma1lboy/rove-client/settings/model.ts"
import * as engineStatus from "@sma1lboy/rove-core/engine/engine-status.ts"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { type KVContext, useKV } from "../../src/tui-react/context/kv"
import { act, renderComponent, waitForFrameText } from "./harness"

const NOOP = (): void => {}

let kv: KVContext | undefined

async function pressTimes(
  h: { mockInput: { pressKey(k: string): void }; frame(): Promise<string> },
  key: string,
  n: number,
) {
  for (let i = 0; i < n; i++) {
    act(() => h.mockInput.pressKey(key))
    await h.frame()
  }
}

function Driver() {
  kv = useKV()
  return <SettingsDialog kv={kv} onClose={NOOP} />
}

describe("SettingsDialog", () => {
  const realFetch = globalThis.fetch
  const savedHome = process.env.ROVE_HOME_DIR
  const probe = spyOn(engineStatus, "detectEngineStatuses").mockImplementation(async (vendors) =>
    vendors.map((vendor) => ({ vendor, binary: { found: true, path: `/bin/${vendor}` }, account: null })),
  )
  beforeAll(() => {
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({ items: [{ full_name: "you/rove-demo", description: "a demo", stargazers_count: 7 }] }),
    })) as unknown as typeof fetch
  })
  afterAll(() => {
    probe.mockRestore()
    globalThis.fetch = realFetch
    if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = savedHome
  })

  it("walks every section with the real j chord and renders each body", async () => {
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-settings-"))
    const { frame, mockInput } = await renderComponent(<Driver />, {
      width: 110,
      height: 90,
      providers: { kv: true, dialog: true },
    })

    let text = await frame()
    expect(text).toContain("Light theme")
    expect(text).toContain("Dark theme")
    expect(text).toContain("Show keyboard hints")

    const press = async (key: string): Promise<string> => {
      act(() => mockInput.pressKey(key))
      return await frame()
    }

    text = await press("j")
    expect(text).toContain("Command layer (ctrl+a)")
    expect(text).toContain("5000ms second-stroke window")
    expect(text).toContain("On-screen entries + complete guide (default)")
    expect(text).toContain("Complete guide only")
    expect(text).toContain("Prefix key")
    text = await press("j")
    expect(text).toContain("Engines Rove can start on this machine")
    expect(text).toMatch(/Claude\s+● .*available/)
    expect(text).toContain("Engine integrations")
    text = await press("j")
    expect(text).toContain("Routing by depth: a session says how deep the work is")
    expect(text).toContain("swift      Claude · sonnet · engine default")
    text = await press("j")
    expect(text).toContain("Kanban and Issues are first-party mods")
    await press("j")
    text = await waitForFrameText(frame, "you/rove-demo")
    expect(text).toContain("★7")
    text = await press("j")
    expect(text).toContain("GitHub issue")
    text = await press("j")
    expect(text).toContain("Reset UI state")
  })

  it("selects and persists the prefix-tap presentation with ordinary Settings keys", async () => {
    const home = mkdtempSync(join(tmpdir(), "rove-prefix-setting-"))
    process.env.ROVE_HOME_DIR = home
    const h = await renderComponent(<Driver />, {
      width: 110,
      height: 90,
      providers: { kv: true, dialog: true },
    })
    const { frame, mockInput } = h

    await pressTimes(h, "j", 1)
    expect(await frame()).toContain("(●) On-screen entries + complete guide (default)")

    await pressTimes(h, "l", 1)
    await pressTimes(h, "j", 1)
    act(() => mockInput.pressEnter())
    act(() => kv?.flush())

    expect(await frame()).toContain("(●) Complete guide only")
    const persisted = JSON.parse(readFileSync(join(home, ".config", "rove", "state.json"), "utf8")) as Record<
      string,
      unknown
    >
    expect(persisted[PREFIX_TAP_PRESENTATION_KEY]).toBe("guide")
  })

  it("Dev → Reload settings applies a hand edit to state.json in place", async () => {
    const home = mkdtempSync(join(tmpdir(), "rove-reload-setting-"))
    process.env.ROVE_HOME_DIR = home
    const h = await renderComponent(<Driver />, {
      width: 110,
      height: 90,
      providers: { kv: true, dialog: true },
    })
    const { frame, mockInput } = h
    await pressTimes(h, "k", 1)
    expect(await frame()).toContain("[ ] Remote workspaces")

    mkdirSync(join(home, ".config", "rove"), { recursive: true })
    writeFileSync(join(home, ".config", "rove", "state.json"), JSON.stringify({ "experimental.remoteProjects": true }))
    await pressTimes(h, "l", 1)
    await pressTimes(h, "j", rowIndex(devRows(false), "dev-reload"))
    act(() => mockInput.pressEnter())
    const text = await frame()
    expect(text).toContain("Reloaded: 1 changed.")
    expect(text).toContain("[x] Remote workspaces")
  })
})
