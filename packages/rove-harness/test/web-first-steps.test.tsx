// @vitest-environment jsdom
import { act, type ReactElement } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest"
import { openNewBot } from "rove-web/src/bots/bots-dialog.tsx"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { type Locale, locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { settingsDeep } from "rove-web/src/settings/settings-rail-state.ts"
import { prefsStore } from "rove-web/src/settings/prefs.ts"
import { EnginesSection } from "rove-web/src/settings/settings-engines.tsx"
import { openSettings } from "rove-web/src/shell/lazy-views.tsx"
import { firstDraft, takeFirstDraft } from "rove-web/src/shell/first-run/first-draft.tsx"
import { WelcomePane } from "rove-web/src/shell/welcome-view.tsx"
import { useStore } from "rove-web/src/store.ts"
import { restoreDrafts } from "rove-web/src/terminal/composer/term-drafts.ts"
import { EngineFailure } from "rove-web/src/terminal/failure/engine-failure.tsx"
import { closeDialog, dialog, menu, newSession } from "rove-web/src/ui.ts"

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
let opensTerminal = false

beforeAll(async () => void (await import("rove-web/src/shell/lazy-settings.tsx")), 120_000)

beforeEach(() => {
  screen.narrow = false
  locale.set("en")
  dialog.set(null)
  prefsStore.set({ ...prefsBefore, prefs: { ...prefsBefore.prefs, settingsStyle: "window" } as never })
  engines = [engine("claude", "Claude Code", { isDefault: true }), engine("codex", "Codex")]
  env = { engines: [], signedOut: [], git: false, appleGit: true, start: null }
  held = {}
  opensTerminal = false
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
    if (op === "welcome.install" && opensTerminal) {
      const { promise, resolve, reject } = Promise.withResolvers<unknown>()
      held[op] = { line: () => {}, resolve, reject }
      return promise
    }
    if (op === "engine.add") {
      if (String((_args as { command?: string }).command).startsWith("nope"))
        return Promise.reject(new BridgeRequestError("NO_PROGRAM", "nope is not on this computer", { program: "nope" }))
      engines = [...engines, engine("my-agent", "My Agent", { custom: true, binaryFound: true })]
      return Promise.resolve({ id: "my-agent" })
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
const install = (row: Element | null) =>
  press(installButton(row)).then(() => press(container.querySelector("[data-field=install-back]") ?? container))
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
    await install(place.row())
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
  expect(settingsDeep.get()?.title).toBe("Claude Code")
  await act(async () => settingsDeep.get()?.back())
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
  await press(container.querySelector('[data-setting-id="engines.absent"] button'))
  await install(row())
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
  await install(row())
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

const lookAgain = () => act(async () => window.dispatchEvent(new Event("focus")))
const stage = () => container.querySelector("[data-field=welcome]")?.getAttribute("data-stage")
const steps = () => [...container.querySelectorAll("[data-step]")].map((step) => `${step.textContent} ${step.getAttribute("data-step")}`)
const asked = (model: AppModel) => vi.mocked(model.client.request).mock.calls.map(([op, args]) => `${op} ${JSON.stringify(args ?? null)}`)
const claude = { id: "claude", name: "Claude Code", signIn: "claude /login" }

test("the first page installs the agent where it is: one press, what the installer says, then the sign-in", async () => {
  const model = await show((m) => <WelcomePane model={m} />)
  expect(stage()).toBe("install")
  expect(container.textContent).toContain("Apple will open a window too")
  await press(container.querySelector("[data-field=first-run-install]"))
  expect(asked(model)).toEqual(expect.arrayContaining(['engine.install {"id":"claude"}', "welcome.installAppleTools null"]))
  await say("Downloading Claude Code for darwin-arm64…")
  expect(stage()).toBe("busy")
  expect(container.querySelector("[data-field=first-run-log]")?.textContent).toBe("Downloading Claude Code for darwin-arm64…")
  expect(steps()).toEqual(["Install now", "git now", "Sign in later"])
  expect(container.querySelector("[data-lack=git]")?.textContent).toContain("press Install in it")
  env = { engines: [], signedOut: [claude], git: true, start: null }
  await act(async () => held["engine.install"]?.resolve({ installed: true }))
  await lookAgain()
  expect(stage()).toBe("signin")
  expect(steps()).toEqual(["Install(done) done", "git(done) done", "Sign in now"])
  expect(container.querySelector("[data-field=first-run-sign-in]")?.textContent).toBe("Sign in to Claude Code")
})

test("what is written while the agent installs is in the new session's message box, and nothing is sent", async () => {
  vi.useFakeTimers()
  env = { engines: [], signedOut: [], git: true, start: null }
  const model = await show((m) => <WelcomePane model={m} />)
  expect(container.querySelector("[data-field=first-draft]")).toBeNull()
  await press(container.querySelector("[data-field=first-run-install]"))
  const area = container.querySelector<HTMLTextAreaElement>("[data-field=first-draft] textarea")
  expect(area?.getAttribute("aria-label")).toBe("Meanwhile, write the first thing you want Claude Code to do")
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, "  list three things to do first ")
    area?.dispatchEvent(new Event("input", { bubbles: true }))
  })
  env = { engines: [claude], signedOut: [], git: true, start: null }
  await act(async () => held["engine.install"]?.resolve({ installed: true }))
  await lookAgain()
  expect(stage()).toBe("done")
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, text)
      area?.dispatchEvent(new Event("input", { bubbles: true }))
    })
  await type("list three things, then pick one")
  await act(async () => area?.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })))
  await act(async () => vi.advanceTimersByTime(2000))
  expect(stage()).toBe("done")
  await type("list three things, then pick one 好")
  await act(async () => area?.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })))
  await act(async () => vi.advanceTimersByTime(10))
  expect(newSession.get()).toMatchObject({ engine: "claude", prompt: "list three things, then pick one 好" })
  expect(asked(model).filter((line) => line.startsWith("task."))).toEqual([])
  newSession.set(null)
  vi.useRealTimers()
})

test("what was written is still there after a look elsewhere and after a reload, and leaving in the middle of an input method word does not hold the page", async () => {
  env = { engines: [], signedOut: [], git: true, start: null }
  await show((m) => <WelcomePane model={m} />)
  await press(container.querySelector("[data-field=first-run-install]"))
  env = { engines: [], signedOut: [claude], git: true, start: null }
  await act(async () => held["engine.install"]?.resolve({ installed: true }))
  await lookAgain()
  const area = container.querySelector<HTMLTextAreaElement>("[data-field=first-draft] textarea")
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, "keep me")
    area?.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await act(async () => root?.unmount())
  await show((m) => <WelcomePane model={m} />)
  const back = container.querySelector<HTMLTextAreaElement>("[data-field=first-draft] textarea")
  expect(back?.value).toBe("keep me")
  restoreDrafts()
  expect(firstDraft.get()).toBe("keep me")
  await act(async () => back?.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })))
  await act(async () => root?.unmount())
  await expect(Promise.race([takeFirstDraft(), new Promise((r) => setTimeout(() => r("stuck"), 50))])).resolves.toBe("keep me")
  firstDraft.set("")
})

test("a computer that had git from the start shows no step for it, and an agent that turns up after a failed install starts a session", async () => {
  env = { engines: [], signedOut: [], git: true, start: null }
  await show((m) => <WelcomePane model={m} />)
  await press(container.querySelector("[data-field=first-run-install]"))
  expect(steps()).toEqual(["Install now", "Sign in later"])
  expect(container.querySelector("[data-lack]")).toBeNull()
  await act(async () => held["engine.install"]?.reject(new BridgeRequestError("INSTALL_FAILED", "curl: could not resolve host")))
  expect(stage()).toBe("failed")
  expect(container.textContent).toContain("Claude Code was not installed: no connection")
  vi.useFakeTimers()
  env = { engines: [claude], signedOut: [], git: true, start: null }
  await lookAgain()
  newSession.set(null)
  await act(async () => vi.advanceTimersByTime(5000))
  expect(newSession.get()).toMatchObject({ engine: "claude", ungrouped: true })
  newSession.set(null)
})

test("a computer whose agent is ready starts the first session with it in one press", async () => {
  vi.useFakeTimers()
  env = { engines: [claude], signedOut: [], git: true, start: null }
  await show((m) => <WelcomePane model={m} />)
  expect(stage()).toBe("ready")
  newSession.set(null)
  await press(container.querySelector("[data-field=start-first-task]"))
  await act(async () => vi.advanceTimersByTime(5000))
  expect(newSession.get()).toMatchObject({ engine: "claude", ungrouped: true })
  newSession.set(null)
})

test("the first page offers the other agents: a press names one on the button, and More ends with a custom one that is added only when its program is there", async () => {
  engines = [...engines, engine("pi", "Pi"), engine("opencode", "OpenCode")]
  env = { engines: [], signedOut: [{ id: "pi", name: "Pi" }], git: true, start: null }
  const model = await show((m) => <WelcomePane model={m} />)
  const cells = () => [...container.querySelectorAll("[data-field=agent-row] [data-chip]")].map((cell) => cell.getAttribute("data-chip"))
  expect(cells()).toEqual(["pi", "claude", "codex"])
  expect(container.querySelector("[data-chip=pi] [data-have]")?.getAttribute("data-have")).toBe("out")
  expect(container.querySelector("[data-chip=pi] .sr-only")?.textContent).toBe("Not signed in")
  const more = container.querySelector<HTMLElement>("[data-field=agent-more]")
  expect(more?.closest("[role=radiogroup]")).toBeNull()
  expect(more?.tabIndex).toBe(0)
  await press(container.querySelector("[data-chip=codex]"))
  expect(container.querySelector("[data-field=first-run-install]")?.textContent).toBe("Install Codex")
  await press(container.querySelector("[data-field=agent-more]"))
  const items = menu.get()?.items ?? []
  expect(items.map((item) => [item.label, item.icon !== undefined])).toEqual([
    ["OpenCode", true],
    ["Custom…", true],
  ])
  await act(async () => items.at(-1)?.run?.())
  const form = () => container.querySelector<HTMLFormElement>("[data-dialogs] [data-field=custom-agent]")
  const add = async (command: string) => {
    const input = form()?.querySelector("input")
    if (!input) throw new Error(container.textContent ?? "")
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, command)
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await act(async () => form()?.requestSubmit())
  }
  await add("nope --fast")
  expect(form()?.textContent).toContain("nope is not on this computer")
  await add("my-agent --fast")
  expect(form()).toBeNull()
  expect(asked(model)).toContain('engine.add {"command":"my-agent --fast"}')
  expect(container.querySelector("[aria-checked=true]")?.getAttribute("data-chip")).toBe("my-agent")
  expect(stage()).toBe("ready")
  expect(document.activeElement?.getAttribute("data-chip")).toBe("my-agent")
  menu.set(null)
})

test("what the bridge says is missing decides the git step: first when agents need it, one press when Rove can install it", async () => {
  env = { engines: [], signedOut: [], git: false, start: null, missing: [{ id: "git", needs: "agents", how: "install" }] }
  const model = await show((m) => <WelcomePane model={m} />)
  expect(stage()).toBe("blocked")
  expect(container.querySelector("[data-field=first-run-install]")).toBeNull()
  expect(steps()).toEqual(["git later", "Install later", "Sign in later"])
  await press(container.querySelector("[data-field=first-run-lack]"))
  expect(asked(model)).toContain('welcome.install {"id":"git"}')
  env = { engines: [], signedOut: [], git: false, start: null, missing: [{ id: "git", needs: "worktrees", how: "self", command: "sudo pacman -S git" }] }
  await lookAgain()
  expect(stage()).toBe("install")
  expect(container.querySelector("[data-lack=git]")?.textContent).toContain("sudo pacman -S git")
})

test("pressing for a terminal says so at once, and a second press does not open another", async () => {
  opensTerminal = true
  env = { engines: [], signedOut: [], git: false, start: null, missing: [{ id: "git", needs: "worktrees", how: "terminal", command: "sudo apk add git" }] }
  const model = await show((m) => <WelcomePane model={m} />)
  const link = container.querySelector<HTMLElement>("[data-lack-press=git]")
  await act(async () => {
    link?.click()
    link?.click()
  })
  expect(container.querySelector("[data-lack=git]")?.textContent).toBe("Opening a terminal…")
  expect(asked(model).filter((call) => call.startsWith("welcome.install"))).toHaveLength(1)
  await act(async () => held["welcome.install"]?.reject(new Error("no tab")))
  expect(container.querySelector("[data-lack-press=git]")).not.toBeNull()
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
    engines = engines.map((e) => (e.id === "claude" ? { ...e, install: null as unknown as string } : e))
    const model = await show((m) => <WelcomePane model={m} />)
    const box = () => container.querySelector("[data-dialogs]")
    const listed = () =>
      vi.waitFor(
        async () => {
          await act(async () => {})
          expect(box()?.querySelector('[data-setting-id="engines.list"]')).toBeTruthy()
        },
        { timeout: 20_000 },
      )
    await press(container.querySelector("[data-field=first-run-set-up]"))
    await listed()
    expect(box()?.textContent).toContain(lang === "en" ? "Switch an agent off" : "关掉某个 agent")
    expect(wordsIn(box())).not.toMatch(OTHER_WORDS[lang])
    await act(async () => closeDialog())
    await act(async () => openSettings(model, "engines"))
    await listed()
    expect(box()?.textContent).toContain(lang === "en" ? "Switch an engine off" : "关掉某个引擎")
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
