// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { showEngineTerminal } from "rove-web/src/blocks/block-terminal.ts"
import { BlockWorkspace } from "rove-web/src/blocks/block-view.tsx"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { narrowView } from "rove-web/src/panels/panel-layout.ts"
import { phoneChatFirst, usePhoneHome } from "rove-web/src/panels/phone-chat-first.ts"
import { followSelection } from "rove-web/src/shell/selection/follow-selection.ts"
import { useStore } from "rove-web/src/store.ts"
import { noteTerminal } from "rove-web/src/transcript/live/asks-terminal.ts"
import { TranscriptView } from "rove-web/src/transcript/transcript-view.tsx"
import { afterEach, expect, test, vi } from "vitest"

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
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  for (const side of ["clientWidth", "clientHeight"])
    Object.defineProperty(HTMLElement.prototype, side, { configurable: true, get: () => 900 })
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(globalThis, { CSS: { supports: () => false } })
vi.mock("rove-web/src/blocks/block-items.tsx", async (original) => ({
  ...(await original<object>()),
  BlockBody: () => null,
}))

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  container.replaceChildren()
})

async function open(id: string, protocol: string, tab: object = {}) {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockResolvedValue({} as never)
  const model = new AppModel(client)
  const task = { id, label: "Fix login", branch: "main", repo: "/w/a", kind: "task", engine: { id: protocol, protocol } }
  model.tasks.set({ tasks: [task] } as never)
  const tabs = [{ id: "tab-1", kind: "engine", title: "x", alive: true, engineAlive: true, engineProtocol: protocol, ...tab }]
  model.tabs.set({ [id]: tabs } as never)
  model.selection.set({ taskId: id, tabId: "tab-1" })
  root = createRoot(container)
  const props = { model, task: task as never, active: true }
  await act(async () => root?.render(<BlockWorkspace {...props} tabs={[]} tabsKnown={false} />))
  const early = shown()
  await act(async () => root?.render(<BlockWorkspace {...props} tabs={tabs as never} tabsKnown />))
  return early
}
const shown = () =>
  [...container.querySelectorAll('[data-block-tab] [aria-selected="true"]')].map((tab) =>
    tab.closest("[data-block-tab]")?.getAttribute("data-block-tab"),
  )

test.each(["running", "waiting", "finished"])(
  "a %s session this browser never opened shows its chat, never the terminal first",
  async (state) => {
    expect(await open(`T-${state}`, "claude", { state })).toEqual(["none"])
    expect(shown()).toEqual(["chat:tab-1"])
    expect(container.querySelector('[data-block-tab="term:tab-1"]')).toBeNull()
  },
)

test("a session whose engine has no chat, and one asked for in its terminal, open on the terminal", async () => {
  await open("T-other", "kimi")
  expect(shown()).toEqual(["term:tab-1"])
  await act(async () => root?.unmount())
  showEngineTerminal("T-pane", "tab-1")
  await open("T-pane", "claude")
  expect(shown()).toEqual(["term:tab-1"])
})

test("while its engine asks what only the terminal can answer a session is its terminal, and then its chat", async () => {
  noteTerminal("T-trust", { source: "terminal", waits: "setup" })
  await open("T-trust", "claude")
  const label = () => container.querySelector("[data-block-tab]")?.textContent
  expect(label()).toBe("x")
  await act(async () => noteTerminal("T-trust", { source: "terminal", said: false }))
  expect(label()).toBe("Chat")
})

const TAIL = [". '/tmp/rove-launch-1.sh'", "Claude Code v2.1.358"]
function seeded(id: string, reply: object) {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation((async (op: string) => (op === "output.read" ? reply : {})) as never)
  const model = new AppModel(client)
  const task = {
    id,
    label: "Fix login",
    branch: "main",
    repo: "/w/a",
    kind: "task",
    engine: { id: "claude", name: "Claude", protocol: "claude" },
  }
  const tab = { id: "tab-1", kind: "engine", title: "x", alive: true, engineAlive: true, engineProtocol: "claude" }
  const arrive = () => {
    model.tasks.set({ tasks: [task] } as never)
    model.tabs.set({ [id]: [tab] } as never)
  }
  return { model, task, arrive }
}

async function chat(id: string, reply: object) {
  const { model, task, arrive } = seeded(id, reply)
  arrive()
  root = createRoot(container)
  await act(async () => root?.render(<TranscriptView model={model} task={task as never} active />))
  return container.textContent ?? ""
}

test("a session nothing was said in yet shows an empty conversation, never its terminal's text", async () => {
  const text = await chat("T-empty", { source: "terminal", terminal: { tail: TAIL }, said: false })
  expect(text).toContain("Nothing said yet.")
  expect(text).not.toContain("rove-launch")
  expect(text).not.toContain("keeps no history")
})

test("while the engine still starts, its launch line is not shown either", async () => {
  const text = await chat("T-starts", { source: "terminal", terminal: { tail: TAIL } })
  expect(text).not.toContain("rove-launch")
})

test("a conversation Rove cannot read still says so", async () => {
  const text = await chat("T-unread", { source: "terminal", terminal: { tail: TAIL }, said: true })
  expect(text).toContain("keeps no history")
})

test("a question about trusting a folder is called that, not a sign-in", async () => {
  const text = await chat("T-asks", { source: "terminal", terminal: { tail: TAIL }, waits: "setup", asks: "trust" })
  expect(text).toContain("Claude asks whether to trust this folder.")
  expect(text).not.toContain("not signed in")
})

function Phone({ model, seen }: { model: AppModel; seen: string[] }) {
  const { taskId } = useStore(model.selection)
  const known = Object.keys(useStore(model.tabs)).includes(taskId ?? "")
  const view = useStore(narrowView)
  usePhoneHome(model, known ? (taskId ?? undefined) : undefined)
  const painted = () => {
    const now = container.textContent ?? ""
    if (seen.at(-1) !== now) seen.push(now)
  }
  return <p ref={() => queueMicrotask(painted)}>{known ? view : "nothing"}</p>
}

test("on a phone a question the chat cannot draw leads to the terminal, and its answer back to the chat", async () => {
  phoneChatFirst.set(true)
  const { model, arrive } = seeded("P-asks", {})
  const seen: string[] = []
  model.selection.set({ taskId: "P-asks", tabId: "tab-1" })
  followSelection(model)
  root = createRoot(container)
  await act(async () => root?.render(<Phone model={model} seen={seen} />))
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false })
  arrive()
  await vi.waitFor(() => expect(container.textContent).toBe("chat"))
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  expect(seen).toEqual(["nothing", "chat"])
  await act(async () => noteTerminal("P-asks", { source: "terminal", waits: "setup" }))
  expect(container.textContent).toBe("terminal")
  await act(async () => noteTerminal("P-asks", { source: "terminal", terminal: { live: true } }))
  expect(container.textContent).toBe("terminal")
  await act(async () => noteTerminal("P-asks", { source: "terminal", terminal: { live: true }, said: false }))
  expect(container.textContent).toBe("chat")
})
