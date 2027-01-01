// @vitest-environment jsdom
import { act, type ReactElement } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest"
import { openNewBot } from "rove-web/src/bots/bots-dialog.tsx"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { type Locale, locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { prefsStore } from "rove-web/src/settings/prefs.ts"
import { EnginesSection } from "rove-web/src/settings/settings-engines.tsx"
import { openSettings } from "rove-web/src/shell/lazy-views.tsx"
import { WelcomePane } from "rove-web/src/shell/welcome-view.tsx"
import { useStore } from "rove-web/src/store.ts"
import { EngineFailure } from "rove-web/src/terminal/failure/engine-failure.tsx"
import { closeDialog, dialog } from "rove-web/src/ui.ts"

const screen = vi.hoisted(() => ({ narrow: false }))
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
    ({
      matches: query.includes("reduced-motion") || (screen.narrow && query.includes("max-width")),
      addEventListener() {},
      removeEventListener() {},
    }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
const prefsBefore = prefsStore.get()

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
let engines: ReturnType<typeof engine>[]
let env: Record<string, unknown>
let held: Record<string, Held>

beforeAll(async () => void (await import("rove-web/src/shell/lazy-settings.tsx")), 120_000)

beforeEach(() => {
  screen.narrow = false
  locale.set("en")
  dialog.set(null)
  prefsStore.set({ ...prefsBefore, prefs: { ...prefsBefore.prefs, settingsStyle: "window" } as never })
  engines = [engine("claude", "Claude Code", { isDefault: true }), engine("codex", "Codex")]
  env = { engines: [], signedOut: [], git: false, appleGit: true, start: null }
  held = {}
})

afterEach(async () => {
  await act(async () => held["engine.install"]?.reject(new Error("over")))
  await act(async () => root?.unmount())
  root = undefined
  container.replaceChildren()
  dialog.set(null)
  prefsStore.set(prefsBefore)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function Dialogs() {
  return <div data-dialogs>{useStore(dialog)}</div>
}

async function show(view: (model: AppModel) => ReactElement): Promise<AppModel> {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, _args: unknown, line?: (text: string) => void) => {
    if (["engine.install", "bots.create", "bots.createAsking"].includes(op)) {
      const { promise, resolve, reject } = Promise.withResolvers<unknown>()
      held[op] = { line: line ?? (() => {}), resolve, reject }
      return promise
    }
    if (op === "engines.settings") return Promise.resolve({ engines })
    if (op === "engines.list") return Promise.resolve({ engines: [] })
    if (op === "welcome.env") return Promise.resolve(env)
    if (op === "prefs.get") return Promise.resolve({ prefs: prefsStore.get().prefs })
    if (op === "bots.endpoint") return Promise.resolve({ baseUrl: "", model: "", keyHint: "" })
    if (op === "phone.list") return Promise.resolve({ phones: [], push: null })
    if (op === "connectors.chat") return Promise.resolve({ connectors: [] })
    if (op === "bots.roles") return Promise.resolve({ roles: [] })
    return Promise.resolve({})
  }) as never)
  const model = new AppModel(client)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <>
        {view(model)}
        <Dialogs />
      </>,
    ),
  )
  return model
}

const say = (text: string) => act(async () => held["engine.install"]?.line(text))
const press = async (el: Element | null | undefined) => {
  expect(el, container.textContent ?? "").toBeTruthy()
  await act(async () => (el as HTMLElement).click())
}
const installButton = (row: Element | null) => row?.querySelector('button[aria-label^="Install "]')
const statusOf = (row: Element | null) => row?.querySelector("[data-engine-installing]")?.textContent

const places = {
  "the list of engines": {
    view: (m: AppModel) => <EnginesSection model={m} />,
    row: () => container.querySelector('[data-setting-id="engines.item:claude"]'),
    open: () => container.querySelector('[data-setting-id="engines.item:claude"] button'),
  },
  "the engines not installed": {
    view: (m: AppModel) => <EnginesSection model={m} />,
    row: () => container.querySelector('[data-engine-absent="codex"]'),
    open: () => container.querySelector('[data-engine-absent="codex"] [data-engine-said] button'),
  },
  "a session that could not start": {
    view: (m: AppModel) => (
      <EngineFailure model={m} failure={{ cause: "notInstalled", engine: "Claude Code", vendor: "claude" }} />
    ),
    row: () => container.querySelector("[data-engine-failure]"),
    open: () => container.querySelector("[data-engine-said] button"),
  },
}

for (const [name, place] of Object.entries(places))
  test(`${name}: an installation is told in Rove's words, the installer's stay behind the details`, async () => {
    await show(place.view)
    await press(container.querySelector('[data-setting-id="engines.absent"] button') ?? container)
    await press(installButton(place.row()))
    await say("Installing Claude Code native build latest...")
    expect(statusOf(place.row())).toBe("Installing…")
    const seen = [...(place.row()?.querySelectorAll("pre") ?? [])].filter((pre) => !pre.closest("[inert]"))
    expect(seen).toEqual([])
    await press(place.open())
    const said = [...(place.row()?.querySelectorAll("pre") ?? [])].find((pre) => !pre.closest("[inert]"))
    expect(said?.textContent).toContain("native build latest")
    await act(async () => {
      held["engine.install"]?.reject(new BridgeRequestError("INSTALL_FAILED", "curl: could not resolve host"))
    })
    expect(place.row()?.textContent).toContain("curl: could not resolve host")
  })

test("on a phone the row tells the same and the sheet holds what the installer says", async () => {
  screen.narrow = true
  await show(places["the list of engines"].view)
  const row = places["the list of engines"].row
  await press(installButton(row()))
  await say("Installing Claude Code native build latest...")
  expect(statusOf(row())).toBe("Installing…")
  expect(container.textContent).not.toContain("native build")
  await press(row()?.querySelector("button"))
  expect(document.body.textContent).toContain("native build")
})

test("an installer that goes quiet, or takes long, says so", async () => {
  vi.useFakeTimers()
  await show(places["the engines not installed"].view)
  const row = places["the engines not installed"].row
  await press(installButton(row()))
  await say("Do you accept? [y/N]")
  await act(async () => vi.advanceTimersByTime(3 * 60_000))
  expect(statusOf(row())).toContain("printed nothing for 3 minutes")
  expect(statusOf(row())).toContain("waiting for an answer")
  await say("Downloading 40%")
  expect(statusOf(row())).toBe("Still installing, 3 minutes so far")
})

test("once installed the row says what is still missing, until the page is left", async () => {
  await show(places["the list of engines"].view)
  const row = places["the list of engines"].row
  await press(installButton(row()))
  const finish = async (more: object) => {
    engines = engines.map((e) => (e.id === "claude" ? { ...e, binaryFound: true, ...more } : e))
    await act(async () => held["engine.install"]?.resolve({ installed: true }))
  }
  await finish({ login: "no" })
  expect(installButton(row())).toBeNull()
  expect(statusOf(row())).toBe("Installed, not signed in yet")
  await act(async () => root?.unmount())
  engines = engines.map((e) => (e.id === "claude" ? { ...e, login: "yes", hooks: "installed" } : e))
  await show(places["the list of engines"].view)
  expect(statusOf(row())).toBeUndefined()
  expect(row()?.textContent).toContain("Ready")
})

const checks = () =>
  [...container.querySelectorAll("[data-check]")].map(
    (row) => `${row.getAttribute("data-check")} ${row.getAttribute("data-ok")}`,
  )
const lookAgain = () => act(async () => window.dispatchEvent(new Event("focus")))

test("the first page shows every step from the start, and git gets its tick like the others", async () => {
  await show((m) => <WelcomePane model={m} />)
  expect(checks()).toEqual(["engine false", "login false", "connect false", "git false"])
  const row = (id: string) => container.querySelector(`[data-check="${id}"]`)
  expect(row("connect")?.querySelector("button")).toBeNull()
  expect(row("connect")?.textContent).toContain("Lets Rove see what an agent is doing")
  expect(row("git")?.textContent).toContain("Lets sessions work side by side without getting in each other's way")
  const claude = { id: "claude", name: "Claude Code" }
  env = { engines: [], signedOut: [claude], connected: false, git: false, appleGit: true, start: null }
  await lookAgain()
  expect(checks()).toEqual(["engine true", "login false", "connect false", "git false"])
  expect(row("connect")?.querySelector("button")?.textContent).toBe("Connect")
  env = { engines: [claude], signedOut: [], connected: true, git: true, start: null }
  await lookAgain()
  expect(checks()).toEqual(["engine true", "login true", "connect true", "git true"])
  expect(row("git")?.textContent).toContain("git is installed")
})

test("a computer that had git from the start shows no row for it", async () => {
  env = { engines: [], signedOut: [], git: true, start: null }
  await show((m) => <WelcomePane model={m} />)
  expect(checks()).toEqual(["engine false", "login false", "connect false"])
})

const OTHER_WORDS: Record<Locale, RegExp> = { en: /engine|hook|skill/i, zh: /引擎|智能体|钩子|技能/ }

function wordsIn(box: Element | null): string {
  const named = [...(box?.querySelectorAll("[aria-label],[title],[placeholder]") ?? [])]
  return [
    box?.textContent,
    ...named.flatMap((el) => ["aria-label", "title", "placeholder"].map((key) => el.getAttribute(key))),
  ].join("\n")
}

for (const lang of ["en", "zh"] as const)
  test(`the settings the first page opens say agent (${lang}); opened by themselves they stay as they are`, async () => {
    locale.set(lang)
    engines.push(
      engine("grok", "Grok", { binaryFound: true, login: "no", hooks: "outdated", skill: "outdated" }),
      engine("amp", "Amp", { binaryFound: true, hooks: "unsupported", skill: "unsupported" }),
      engine("mine", "Mine", { binaryFound: true, custom: true }),
    )
    const model = await show((m) => <WelcomePane model={m} />)
    const box = () => container.querySelector("[data-dialogs]")
    const listed = () =>
      vi.waitFor(
        async () => {
          await act(async () => {})
          expect(box()?.querySelector('[data-setting-id="engines.skill"]')).toBeTruthy()
        },
        { timeout: 20_000 },
      )
    await press(container.querySelector('[data-check="engine"] button'))
    await listed()
    expect(box()?.textContent).toContain(lang === "en" ? "Let Rove see what agents are doing" : "让 Rove 看到 agent 在做什么")
    expect(wordsIn(box())).not.toMatch(OTHER_WORDS[lang])
    await act(async () => closeDialog())
    await act(async () => openSettings(model, "engines"))
    await listed()
    expect(box()?.textContent).toContain(lang === "en" ? "Engine integrations" : "引擎接入")
  })

for (const narrow of [false, true])
  test(`the first bot's dialog keeps its heading and calls no name taken while it closes (${narrow ? "phone" : "computer"})`, async () => {
    screen.narrow = narrow
    const model = await show(() => <></>)
    await act(async () => model.tasks.set({ tasks: [], archived: [] } as never))
    await act(async () => openNewBot(model, { made: () => {}, cancelled: () => {} }, "own"))
    const box = container.querySelector("[data-dialogs]") as HTMLElement
    const name = box.querySelector("input[aria-label=Name]") as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(name, "Milo")
      name.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(box.textContent).toContain("Add your first bot")
    await act(async () => box.querySelector("form")?.requestSubmit())
    expect(held["bots.create"]).toBeDefined()
    const milo = { id: "b1", label: "Milo", repo: "/bots/milo", connector: "bot" }
    await act(async () => model.tasks.set({ tasks: [milo], archived: [] } as never))
    expect(box.textContent).toContain("Add your first bot")
    expect(box.textContent).not.toContain("already have a bot")
    const atTheEnd = new Promise<string | null>((resolve) => {
      const stop = dialog.subscribe(() => {
        stop()
        resolve(box.textContent)
      })
    })
    await act(async () => held["bots.create"]?.resolve({ taskId: "b1", checkins: true }))
    expect(await atTheEnd).toContain("Add your first bot")
    expect(box.textContent).toBe("")
  })
