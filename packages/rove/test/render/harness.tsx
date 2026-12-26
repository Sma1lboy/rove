/** @jsxImportSource @opentui/react */

import { afterAll, afterEach, beforeAll } from "bun:test"
import { EventEmitter } from "node:events"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type CapturedFrame, RGBA } from "@opentui/core"
import { type MockInput, type MockMouse, type TestRenderer, createTestRenderer } from "@opentui/core/testing"
import { type Root, createRoot } from "@opentui/react"
import { resetPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { resetPrefixHud, setPrefixHudClock } from "@sma1lboy/rove-client/keys/prefix-hud.ts"
import { modPageErrorState } from "@sma1lboy/rove-client/lib/page-errors.ts"
import { SECTIONS, type SectionId } from "@sma1lboy/rove-client/settings/model.ts"
import { SIDEBAR_ROWS_KEY } from "@sma1lboy/rove-core/state/sidebar/sidebar-rows.ts"
import { DEFAULT_THEME_MODE } from "@sma1lboy/rove-core/theme/theme-data.ts"
import { type ReactNode, act, useEffect } from "react"
import { draftsPath, flushDrafts, loadDrafts } from "../../src/state/drafts"
import { FocusProvider } from "../../src/tui-react/context/focus"
import { KVProvider, useKV } from "../../src/tui-react/context/kv"
import { NotificationsProvider } from "../../src/tui-react/context/notifications"
import {
  DEFAULT_THEME,
  ThemeProvider,
  setFocusAccent,
  setTheme,
  setThemeMode,
  setTransparentBackground,
} from "../../src/tui-react/context/theme"
import { registerBundledMods } from "../../src/tui-react/pages/bundled-pages"
import { registerCorePages } from "../../src/tui-react/pages/core-pages"
import { DialogProvider } from "../../src/tui-react/ui/dialog"
import { resetRowStatusForTests } from "../../src/tui-react/workspace/sidebar/row-status-sync"
import { resetTabsSyncForTests } from "../../src/tui-react/workspace/tabs/tabs-sync"

registerCorePages()
registerBundledMods(() => true)

export { act }

export interface ProviderFlags {
  theme?: boolean
  kv?: boolean | "answered"
  focus?: boolean
  dialog?: boolean
  notifications?: boolean
}

export interface RenderOptions {
  exitOnCtrlC?: boolean
  width?: number
  height?: number
  providers?: ProviderFlags
}

export interface RenderHandle {
  renderer: TestRenderer
  mockInput: MockInput
  mockMouse: MockMouse
  frame: () => Promise<string>
  rerender: () => Promise<void>
  spans: () => Promise<CapturedFrame>
  resize: (width: number, height: number) => void
  destroy: () => void
}

const liveRenderers = new Map<TestRenderer, Root>()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function unmount(renderer: TestRenderer): void {
  const root = liveRenderers.get(renderer)
  liveRenderers.delete(renderer)
  try {
    act(() => root?.unmount())
  } finally {
    renderer.destroy()
  }
}

EventEmitter.defaultMaxListeners = 200

function resetSharedState(): void {
  resetPrefixHud()
  resetPrefixConfiguration()
  resetTabsSyncForTests()
  resetRowStatusForTests()
  modPageErrorState.set([])
  setTheme("light", DEFAULT_THEME)
  setTheme("dark", DEFAULT_THEME)
  setThemeMode(DEFAULT_THEME_MODE)
  setFocusAccent("primary")
  setTransparentBackground(true)
}

afterEach(() => {
  setPrefixHudClock(null)
  for (const renderer of [...liveRenderers.keys()]) {
    try {
      unmount(renderer)
    } catch {}
  }
  resetSharedState()
  flushDrafts()
  rmSync(draftsPath(), { force: true })
  loadDrafts()
})

export function installAdvanceablePrefixHudClock(): { advance(ms: number): void } {
  let offset = 0
  let nextId = 1
  const pending = new Map<number, { at: number; fn: () => void }>()
  const now = (): number => Date.now() + offset
  setPrefixHudClock({
    now,
    schedule: (fn, ms) => {
      const id = nextId++
      pending.set(id, { at: now() + ms, fn })
      return () => pending.delete(id)
    },
  })
  return {
    advance(ms: number) {
      offset += ms
      for (;;) {
        const due = [...pending].filter(([, timer]) => timer.at <= now()).sort((a, b) => a[1].at - b[1].at)
        if (due.length === 0) return
        for (const [id, timer] of due) {
          pending.delete(id)
          timer.fn()
        }
      }
    },
  }
}

function FlushOnUnmount() {
  const { flush } = useKV()
  useEffect(() => () => void flush(), [flush])
  return null
}

function AnsweredPrompts(props: { children: ReactNode }): ReactNode {
  const kv = useKV()
  if (kv.get(SIDEBAR_ROWS_KEY, undefined) === undefined) kv.setQuiet(SIDEBAR_ROWS_KEY, "twoLine")
  return props.children
}

function withProviders(ui: ReactNode, flags: ProviderFlags | undefined): ReactNode {
  const { theme = true, kv = false, focus = false, dialog = false, notifications = false } = flags ?? {}
  let node = ui
  if (notifications) node = <NotificationsProvider>{node}</NotificationsProvider>
  if (dialog) node = <DialogProvider>{node}</DialogProvider>
  if (focus) node = <FocusProvider>{node}</FocusProvider>
  if (kv === "answered") node = <AnsweredPrompts>{node}</AnsweredPrompts>
  if (kv)
    node = (
      <KVProvider>
        <FlushOnUnmount />
        {node}
      </KVProvider>
    )
  if (theme) node = <ThemeProvider theme="claude">{node}</ThemeProvider>
  return node
}

export function colorsJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (v instanceof RGBA ? v.toInts().join(",") : v))
}

export function settle(ms = 60): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function openSettingsSection(h: Pick<RenderHandle, "mockInput" | "frame">, id: SectionId): Promise<void> {
  for (let i = SECTIONS.findIndex((section) => section.id === id); i > 0; i--) {
    act(() => h.mockInput.pressKey("j"))
    await h.frame()
  }
}

export async function waitForFrameText(
  frame: () => Promise<string>,
  text: string,
  { timeoutMs = 5_000, intervalMs = 25 }: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  let current = await frame()
  while (!current.includes(text)) {
    if (Date.now() >= deadline) {
      throw new Error(`frame did not contain ${JSON.stringify(text)} within ${timeoutMs}ms:\n${current}`)
    }
    await settle(intervalMs)
    current = await frame()
  }
  return current
}

export async function renderComponent(ui: ReactNode, options: RenderOptions = {}): Promise<RenderHandle> {
  const { width = 80, height = 24, providers } = options
  const wrapped = withProviders(ui, providers)
  const { renderer, mockInput, mockMouse, flush, captureCharFrame, captureSpans, resize } = await createTestRenderer({
    width,
    height,
    exitOnCtrlC: options.exitOnCtrlC,
  })
  const root = createRoot(renderer)
  liveRenderers.set(renderer, root)
  act(() => root.render(wrapped))
  await flush()

  return {
    renderer,
    mockInput,
    mockMouse,
    frame: async () => {
      await flush()
      return captureCharFrame()
    },
    rerender: async () => {
      await flush()
    },
    spans: async () => {
      await flush()
      return captureSpans()
    },
    resize,
    destroy: () => unmount(renderer),
  }
}

process.env.ROVE_HOME_DIR ??= mkdtempSync(join(tmpdir(), "rove-render-process-home-"))

export function isolateHome(): void {
  const saved = process.env.ROVE_HOME_DIR
  beforeAll(() => {
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-render-home-"))
  })
  afterAll(() => {
    if (saved === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = saved
  })
}
