/** @jsxImportSource @opentui/react */

import { afterAll, expect, spyOn, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as engineStatus from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { currentLang, setLocaleLang } from "@sma1lboy/rove-core/i18n/index.ts"
import { loadStateFile, patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { type KVContext, useKV } from "../../src/tui-react/context/kv"
import { act, openSettingsSection, renderComponent, waitForFrameText } from "./harness"

const NOOP = (): void => {}

const savedHome = process.env.ROVE_HOME_DIR
const probe = spyOn(engineStatus, "detectEngineStatuses").mockImplementation(async (vendors) =>
  vendors.map((vendor) => ({
    vendor,
    binary: vendor === "aider" ? { found: false, error: "not found" } : { found: true, path: `/bin/${vendor}` },
    account: null,
  })),
)
afterAll(() => {
  probe.mockRestore()
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
})

function markOf(frame: string, name: string): string | undefined {
  const line = frame.split("\n").find((l) => l.includes(name) && l.includes("●"))
  return line?.match(/\b(available|off)\b/)?.[1]
}

function Driver() {
  const kv = useKV()
  return <SettingsDialog kv={kv} onClose={NOOP} />
}

test("space switches the focused engine off and back on", async () => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-engine-toggle-"))
  const { frame, mockInput } = await renderComponent(<Driver />, {
    width: 110,
    height: 40,
    providers: { kv: true, dialog: true },
  })
  const press = async (key: string): Promise<string> => {
    act(() => mockInput.pressKey(key))
    return await frame()
  }

  await openSettingsSection({ frame, mockInput }, "engines")
  await press("l")
  const enabled = await press("j")
  expect(markOf(enabled, "Codex")).toBe("available")

  expect(markOf(await press(" "), "Codex")).toBe("off")
  expect(markOf(await press(" "), "Codex")).toBe("available")
})

test("switching an engine off keeps the one another client switched off a moment earlier", async () => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-engine-two-clients-"))
  const win: { kv?: KVContext } = {}
  function Window() {
    win.kv = useKV()
    return <SettingsDialog kv={win.kv} onClose={NOOP} />
  }
  const { frame, mockInput } = await renderComponent(<Window />, {
    width: 110,
    height: 40,
    providers: { kv: true, dialog: true },
  })
  const press = async (key: string): Promise<string> => {
    act(() => mockInput.pressKey(key))
    return await frame()
  }
  await openSettingsSection({ frame, mockInput }, "engines")
  await press("l")
  await press("j")

  patchStateFile({ disabledEngineIds: ["copilot"] })
  const after = await press(" ")
  act(() => void win.kv?.flush())

  expect(loadStateFile().disabledEngineIds).toEqual(["copilot", "codex"])
  expect(markOf(after, "Codex")).toBe("off")
  expect(markOf(after, "Copilot")).toBe("off")
})

test("clicking the available mark toggles it instead of opening the command editor", async () => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-engine-click-"))
  const { frame, mockInput, mockMouse } = await renderComponent(<Driver />, {
    width: 110,
    height: 40,
    providers: { kv: true, dialog: true },
  })
  await openSettingsSection({ frame, mockInput }, "engines")

  const lines = (await frame()).split("\n")
  const y = lines.findIndex((line) => line.includes("Codex") && line.includes("●"))
  expect(y).toBeGreaterThan(-1)
  const x = (lines[y] as string).indexOf("available") + 2

  await act(async () => {
    await mockMouse.click(x, y)
  })

  const after = await frame()
  expect(after).not.toContain("Codex launch command")
  expect(markOf(after, "Codex")).toBe("off")
})

test("one line per engine; a renamed engine keeps its registry name as a subtitle", async () => {
  const home = mkdtempSync(join(tmpdir(), "rove-engine-rename-"))
  const configDir = join(home, ".config", "rove")
  mkdirSync(configDir, { recursive: true })
  writeFileSync(
    join(configDir, "state.json"),
    JSON.stringify({
      "engineName.codex": "Work Codex",
      customEngineIds: ["aider"],
      "engineName.aider": "Aider",
      "engineCommand.aider": "aider-not-on-this-machine --model sonnet",
      disabledEngineIds: ["aider"],
    }),
  )
  process.env.ROVE_HOME_DIR = home
  const { frame, mockInput } = await renderComponent(<Driver />, {
    width: 110,
    height: 44,
    providers: { kv: true, dialog: true },
  })
  const press = async (key: string): Promise<string> => {
    act(() => mockInput.pressKey(key))
    return await frame()
  }
  await openSettingsSection({ frame, mockInput }, "engines")
  await press("l")
  await press("j")
  const text = await waitForFrameText(frame, "Not on PATH")

  const lines = text.split("\n")
  const codexRow = lines.find((l) => l.includes("Work Codex") && l.includes("●")) ?? ""
  expect(codexRow).toContain("(Codex)")
  expect(markOf(text, "Work Codex")).toBe("available")
  const aiderRow = lines.find((l) => l.includes("Aider") && l.includes("●")) ?? ""
  expect(aiderRow).toContain("(custom)")
  expect(aiderRow).toContain("Not on PATH")
  expect(markOf(text, "Aider")).toBeUndefined()
  expect(text).toMatch(/Command\s+codex/)
  expect(text).toContain("Engine integrations")
})

test.each([
  [80, "en"],
  [60, "en"],
  [60, "zh"],
] as const)("every engine keeps its name, whole status and default mark %i columns wide in %s", async (width, lang) => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-engine-narrow-"))
  const before = currentLang()
  setLocaleLang(lang)
  try {
    const { frame, mockInput } = await renderComponent(<Driver />, {
      width,
      height: 60,
      providers: { kv: true, dialog: true },
    })
    act(() => mockInput.pressKey("j"))
    act(() => mockInput.pressKey("j"))
    const text = await frame()
    const lines = text.split("\n").map((line) =>
      line
        .replace("█", " ")
        .replace(/[\u4e00-\u9fff]/g, "$& ")
        .slice(17)
        .trim(),
    )
    const rows = lines.slice(
      lines.findIndex((line) => line.startsWith("Claude")),
      lines.findIndex((line) => line.startsWith("+ ")),
    )
    for (const name of ["Claude", "Codex", "Copilot"]) {
      expect(rows.some((row) => new RegExp(`^${name}( +●.*)?$`).test(row))).toBe(true)
    }
    expect(rows).not.toContain("")
    expect(rows.join("\n")).not.toContain("...")
    expect(rows.join("\n")).toMatch(lang === "zh" ? /默 认$/m : /default$/m)
  } finally {
    setLocaleLang(before)
  }
})
