import { act, type ReactElement } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { prefsStore } from "rove-web/src/settings/prefs.ts"
import { useStore } from "rove-web/src/store.ts"
import { dialog } from "rove-web/src/ui.ts"
import { screen } from "./first-steps-dom.ts"


Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
export const container = document.createElement("div")
document.body.append(container)
const prefsBefore = prefsStore.get()

export const engine = (id: string, name: string, more = {}) => ({
  id,
  name,
  custom: false,
  enabled: true,
  isDefault: false,
  canBeDefault: true,
  binary: id,
  command: id,
  customized: false,
  binaryFound: false,
  install: `install ${id}`,
  login: "unknown",
  hooks: "not-installed",
  markers: true,
  screen: true,
  skill: "not-installed",
  profilable: true,
  ...more,
})

interface Held {
  readonly line: (text: string) => void
  readonly resolve: (value: unknown) => void
  readonly reject: (err: Error) => void
}
export const kit = {
  engines: [] as ReturnType<typeof engine>[],
  env: {} as Record<string, unknown>,
  held: {} as Record<string, Held>,
  opensTerminal: false,
  root: undefined as ReturnType<typeof createRoot> | undefined,
}

beforeAll(async () => void (await import("rove-web/src/shell/lazy-settings.tsx")), 120_000)

beforeEach(() => {
  screen.narrow = false
  locale.set("en")
  dialog.set(null)
  prefsStore.set({ ...prefsBefore, prefs: { ...prefsBefore.prefs, settingsStyle: "window" } as never })
  kit.engines = [engine("claude", "Claude Code", { isDefault: true }), engine("codex", "Codex")]
  kit.env = { engines: [], signedOut: [], git: false, appleGit: true, start: null }
  kit.held = {}
  kit.opensTerminal = false
})

afterEach(async () => {
  await act(async () => kit.held["engine.install"]?.reject(new Error("over")))
  await act(async () => kit.root?.unmount())
  kit.root = undefined
  container.replaceChildren()
  dialog.set(null)
  prefsStore.set(prefsBefore)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function Dialogs() {
  return <div data-dialogs>{useStore(dialog)}</div>
}

export async function show(view: (model: AppModel) => ReactElement): Promise<AppModel> {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, _args: unknown, line?: (text: string) => void) => {
    if (["engine.install", "bots.create", "bots.createAsking"].includes(op)) {
      const { promise, resolve, reject } = Promise.withResolvers<unknown>()
      kit.held[op] = { line: line ?? (() => {}), resolve, reject }
      return promise
    }
    if (op === "welcome.install" && kit.opensTerminal) {
      const { promise, resolve, reject } = Promise.withResolvers<unknown>()
      kit.held[op] = { line: () => {}, resolve, reject }
      return promise
    }
    if (op === "engine.add") {
      if (String((_args as { command?: string }).command).startsWith("nope"))
        return Promise.reject(new BridgeRequestError("NO_PROGRAM", "nope is not on this computer", { program: "nope" }))
      kit.engines = [...kit.engines, engine("my-agent", "My Agent", { custom: true, binaryFound: true })]
      return Promise.resolve({ id: "my-agent" })
    }
    if (op === "engines.settings") return Promise.resolve({ engines: kit.engines })
    if (op === "engines.list") return Promise.resolve({ engines: [] })
    if (op === "welcome.env") return Promise.resolve(kit.env)
    if (op === "prefs.get") return Promise.resolve({ prefs: prefsStore.get().prefs })
    if (op === "bots.endpoint") return Promise.resolve({ baseUrl: "", model: "", keyHint: "" })
    if (op === "phone.list") return Promise.resolve({ phones: [], push: null })
    if (op === "connectors.chat") return Promise.resolve({ connectors: [] })
    if (op === "bots.roles") return Promise.resolve({ roles: [] })
    return Promise.resolve({})
  }) as never)
  const model = new AppModel(client)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  kit.root = createRoot(container)
  await act(async () =>
    kit.root?.render(
      <>
        {view(model)}
        <Dialogs />
      </>,
    ),
  )
  return model
}
export const say = (text: string) => act(async () => kit.held["engine.install"]?.line(text))
export const press = async (el: Element | null | undefined) => {
  expect(el, container.textContent ?? "").toBeTruthy()
  await act(async () => (el as HTMLElement).click())
}
