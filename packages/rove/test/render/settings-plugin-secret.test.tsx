/** @jsxImportSource @opentui/react */

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setPluginSetting } from "@sma1lboy/rove-client/lib/plugins-core.ts"
import { readPluginSettings } from "@sma1lboy/rove-daemon/plugins/settings-env"
import { RenameTaskDialog } from "../../src/tui-react/component/rename-task-dialog"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { useKV } from "../../src/tui-react/context/kv"
import { act, renderComponent } from "./harness"

const NOOP = (): void => {}

const REAL_HOME_DIR = process.env.ROVE_HOME_DIR

const REAL_FETCH = globalThis.fetch
beforeAll(() => {
  globalThis.fetch = (async () => ({ ok: true, json: async () => ({ items: [] }) })) as unknown as typeof fetch
})
afterAll(() => {
  globalThis.fetch = REAL_FETCH
})
afterEach(() => {
  if (REAL_HOME_DIR !== undefined) {
    process.env.ROVE_HOME_DIR = REAL_HOME_DIR
    return
  }
  // biome-ignore lint/performance/noDelete: restoring an unset env var
  delete process.env.ROVE_HOME_DIR
})
const TOKEN = "sk-live-51H8xQ2eZvKYlo"

const manifestFor = (id: string): string => `id = "${id}"
name = "Secret Demo"
version = "0.1.0"
min_rove_version = "0.1.0"

[[settings]]
key = "EX_PLAIN_NAME"
label = "Display name"
type = "string"

[[settings]]
key = "EX_SECRET_TOKEN"
label = "API key"
type = "secret"
`

function seedHome(id: string): string {
  const home = mkdtempSync(join(tmpdir(), "rove-secret-row-"))
  const root = mkdtempSync(join(tmpdir(), "rove-secret-root-"))
  writeFileSync(join(root, "rove-plugin.toml"), manifestFor(id))
  mkdirSync(join(home, ".rove"), { recursive: true })
  writeFileSync(
    join(home, ".rove", "plugins.json"),
    JSON.stringify({
      plugins: [
        {
          id,
          source: { kind: "link" },
          root,
          enabled: true,
          version: "0.1.0",
          installedAt: 1,
        },
      ],
    }),
  )
  const config = join(home, ".rove", "plugins", id, "config")
  mkdirSync(config, { recursive: true })
  writeFileSync(join(config, ".env"), `EX_PLAIN_NAME=Rover\nEX_SECRET_TOKEN=${TOKEN}\n`)
  return home
}

async function openPlugins(mockInput: { pressKey: (k: string) => void }, frame: () => Promise<string>): Promise<void> {
  for (const key of ["k", "k", "k", "k", "l"]) {
    act(() => mockInput.pressKey(key))
    await frame()
  }
}

function Driver() {
  const kv = useKV()
  return <SettingsDialog kv={kv} onClose={NOOP} />
}

test("the secret's value never reaches the frame, while a plain row still shows its own", async () => {
  process.env.ROVE_HOME_DIR = seedHome("example.maskrow")
  const { frame, mockInput } = await renderComponent(<Driver />, {
    width: 110,
    height: 40,
    providers: { kv: true, dialog: true },
  })
  await openPlugins(mockInput, frame)

  const rendered = await frame()
  expect(rendered).toContain("API key")
  expect(rendered).toContain("••••")
  expect(rendered).not.toContain(TOKEN.slice(0, 6))
  expect(rendered).toContain("Rover")
})

function captureDialog(answer: string | undefined) {
  const seen: { current: string; placeholder?: string }[] = []
  let markAnswered: () => void = () => {}
  const settled = new Promise<void>((resolve) => {
    markAnswered = resolve
  })
  const original = RenameTaskDialog.show
  RenameTaskDialog.show = (async (_dialog: unknown, current: string, opts?: { placeholder?: string }) => {
    seen.push({ current, placeholder: opts?.placeholder })
    markAnswered()
    return answer
  }) as typeof RenameTaskDialog.show
  return {
    seen,
    settled,
    restore: () => {
      RenameTaskDialog.show = original
    },
  }
}

async function activateSecretRow(
  mockInput: { pressKey: (k: string) => void },
  mockMouse: { click: (x: number, y: number) => Promise<void> },
  frame: () => Promise<string>,
): Promise<void> {
  await openPlugins(mockInput, frame)
  const lines = (await frame()).split("\n")
  const y = lines.findIndex((line) => line.includes("API key"))
  expect(y).toBeGreaterThan(-1)
  const x = (lines[y] as string).indexOf("API key") + 2
  await act(async () => {
    await mockMouse.click(x, y)
  })
}

test("editing a secret opens an EMPTY field, never pre-filled with the stored key", async () => {
  process.env.ROVE_HOME_DIR = seedHome("example.emptyedit")
  const dialog = captureDialog(undefined)
  try {
    const { frame, mockInput, mockMouse } = await renderComponent(<Driver />, {
      width: 110,
      height: 40,
      providers: { kv: true, dialog: true },
    })
    await activateSecretRow(mockInput, mockMouse, frame)
    await dialog.settled
    expect(dialog.seen).toHaveLength(1)
    expect(dialog.seen[0]?.current).toBe("")
    expect(dialog.seen[0]?.placeholder ?? "").not.toContain(TOKEN.slice(0, 6))
  } finally {
    dialog.restore()
  }
})

test("a submitted secret is stored verbatim — masking is display-only", () => {
  const home = seedHome("example.storeverbatim")
  setPluginSetting("example.storeverbatim", "EX_SECRET_TOKEN", "sk-live-REPLACEMENT", home)
  expect(readPluginSettings("example.storeverbatim", home).EX_SECRET_TOKEN).toBe("sk-live-REPLACEMENT")
})
