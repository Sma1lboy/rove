// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { installAt } from "rove-web/src/settings/engines/install-page.tsx"
import { prefsStore } from "rove-web/src/settings/prefs.ts"
import { EnginesSection } from "rove-web/src/settings/settings-engines.tsx"
import { registerOpenActions } from "rove-web/src/shell/open-actions.ts"
import { useStore } from "rove-web/src/store.ts"
import { dialog, toasts } from "rove-web/src/ui.ts"

vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"]) {
    const values = new Map<string, string>()
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    })
  }
  window.matchMedia = (query: string) =>
    ({ matches: query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})

const container = document.createElement("div")
let root: ReturnType<typeof createRoot> | undefined
const engine = (id: string, name: string, more = {}) => ({
  id,
  name,
  custom: false,
  enabled: true,
  isDefault: false,
  canBeDefault: true,
  binary: id,
  command: id,
  customized: false,
  binaryFound: true,
  install: `install ${id}`,
  login: "yes",
  hooks: "installed",
  markers: true,
  screen: true,
  skill: "installed",
  profilable: true,
  ...more,
})
let engines: ReturnType<typeof engine>[]
let env: Record<string, unknown>
let installed: ((value: unknown) => void) | undefined
let refused: ((why: Error) => void) | undefined
let asked: string[]
let signedIn = false

function Dialogs() {
  return <div data-dialogs>{useStore(dialog)}</div>
}

async function show(): Promise<AppModel> {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, args: unknown) => {
    asked.push(`${op} ${JSON.stringify(args ?? null)}`)
    if (op === "engine.install") return new Promise((resolve, reject) => void ((installed = resolve), (refused = reject)))
    if (op === "engine.add") {
      engines = [...engines, engine("my-agent", "My Agent", { custom: true })]
      return Promise.resolve({ id: "my-agent" })
    }
    if (op === "task.tabs") return Promise.resolve({ tabs: [] })
    if (op === "task.openScratch") return Promise.resolve({ taskId: "login" })
    if (op === "welcome.signedIn") return Promise.resolve({ signedIn })
    if (op === "engines.settings") return Promise.resolve({ engines })
    if (op === "engines.list") return Promise.resolve({ engines: [] })
    if (op === "welcome.env") return Promise.resolve(env)
    if (op === "prefs.get") return Promise.resolve({ prefs: prefsStore.get().prefs })
    if (op === "bots.endpoint") return Promise.resolve({ baseUrl: "", model: "", keyHint: "" })
    return Promise.resolve({})
  }) as never)
  const model = new AppModel(client)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <>
        <EnginesSection model={model} />
        <Dialogs />
      </>,
    ),
  )
  await act(async () => {})
  return model
}
const press = async (el: Element | null | undefined) => {
  expect(el, container.textContent ?? "").toBeTruthy()
  await act(async () => (el as HTMLElement).click())
}
const field = (name: string) => container.querySelector(`[data-field=${name}]`)
const stage = () => field("install-page")?.getAttribute("data-stage")

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(async () => void (await import("rove-web/src/shell/lazy-settings.tsx")), 120_000)
beforeEach(() => {
  locale.set("en")
  document.body.append(container)
  asked = []
  signedIn = false
  engines = [engine("claude", "Claude Code", { isDefault: true }), engine("codex", "Codex", { binaryFound: false, login: "unknown" })]
  env = { engines: [{ id: "claude", name: "Claude Code" }], signedOut: [], git: true, start: null, missing: [] }
})
afterEach(async () => {
  await act(async () => root?.unmount())
  container.remove()
  dialog.set(null)
  installAt.set(null)
  toasts.set([])
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test("Install on a row opens the agent's own page with the install running; leaving keeps it on the row, and it says so when it is done", async () => {
  await show()
  await press(container.querySelector('[data-setting-id="engines.absent"] button'))
  await press(container.querySelector('[data-engine-absent="codex"] button[aria-label="Install Codex"]'))
  expect(asked).toContain('engine.install {"id":"codex"}')
  expect(stage()).toBe("busy")
  expect(field("agent-row")).toBeNull()
  expect(field("first-draft")).toBeNull()
  expect(field("install-page")?.textContent).toContain("Installing Codex")
  await press(field("install-back"))
  expect(field("install-page")).toBeNull()
  expect(container.querySelector('[data-engine-absent="codex"] [data-engine-installing]')?.textContent).toBe("Installing…")
  engines = engines.map((e) => (e.id === "codex" ? { ...e, binaryFound: true, login: "no" } : e))
  env = { ...env, signedOut: [{ id: "codex", name: "Codex", signIn: "codex login" }] }
  await act(async () => installed?.({ installed: true }))
  const said = toasts.get().find((item) => item.text === "Codex is installed")
  expect(said?.action?.label).toBe("Sign in")
  expect(container.querySelector('[data-engine="codex"] [data-field=engine-sign-in]')?.textContent).toBe("Sign in")
  await act(async () => said?.action?.run())
  expect(stage()).toBe("signin")
  expect(field("first-run-sign-in")?.textContent).toBe("Sign in to Codex")
})

test("an install that failed and is tried again from its page still says so when it is done", async () => {
  await show()
  await press(container.querySelector('[data-setting-id="engines.absent"] button'))
  await press(container.querySelector('[data-engine-absent="codex"] button[aria-label="Install Codex"]'))
  await act(async () => refused?.(new Error("no network")))
  expect(stage()).toBe("failed")
  await press(field("first-run-retry"))
  await press(field("install-back"))
  await act(async () => installed?.({ installed: true }))
  expect(toasts.get().map((item) => item.text)).toContain("Codex is installed")
})

test("Custom… under the list adds an agent with the first page's dialog", async () => {
  await show()
  await press(field("engines-custom"))
  const form = container.querySelector<HTMLFormElement>("[data-field=custom-agent]")
  const input = form?.querySelector("input")
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "my-agent --fast")
    input?.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await act(async () => form?.requestSubmit())
  expect(asked).toContain('engine.add {"command":"my-agent --fast"}')
  expect(container.querySelector("[data-field=custom-agent]")).toBeNull()
  expect(container.querySelector('[data-engine="my-agent"]')?.textContent).toContain("My Agent")
})

test("a sign-in that ends while its session is showing comes back to Settings; from another session it only says so", async () => {
  const opened = vi.fn()
  registerOpenActions({ openSettings: opened } as never)
  const out = { binaryFound: true, login: "no" }
  engines = [...engines.map((e) => (e.id === "codex" ? { ...e, ...out } : e)), engine("pi", "Pi", out)]
  env = { ...env, signedOut: [{ id: "codex", name: "Codex" }, { id: "pi", name: "Pi" }] }
  const model = await show()
  await act(async () => model.tasks.set({ tasks: [{ id: "login" }, { id: "other" }], archived: [] } as never))
  vi.useFakeTimers()
  for (const [id, name, at] of [["codex", "Codex", "other"], ["pi", "Pi", "login"]] as const) {
    signedIn = false
    await press(container.querySelector(`[data-engine="${id}"] [data-field=engine-sign-in]`))
    await press(field("first-run-sign-in"))
    await act(async () => model.select(at))
    signedIn = true
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)))
    expect(installAt.get()).toBeNull()
    expect(opened).toHaveBeenCalledTimes(at === "login" ? 1 : 0)
    expect(toasts.get().some((item) => item.text === `${name} is signed in`)).toBe(at === "other")
  }
  expect(asked.filter((line) => line.startsWith("task.delete"))).toHaveLength(2)
})
