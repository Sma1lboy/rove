type Step = readonly [string, ...unknown[]]
const { shared, own, steps, search, live, cached } = (await Bun.stdin.json()) as {
  shared: [string, string][]
  own: [string, string][]
  steps: Step[]
  search: string
  live: readonly Record<string, unknown>[]
  cached: boolean
}
const box = (kept: Map<string, string>) => ({
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
})
const everyTab = new Map(shared)
const thisTab = new Map(own)
if (!cached) everyTab.delete("rove.web.boot.v1")
const leaving: (() => void)[] = []
Object.assign(globalThis, {
  localStorage: box(everyTab),
  sessionStorage: box(thisTab),
  window: {
    setTimeout: () => 0,
    innerWidth: 390,
    location: { search },
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    addEventListener: (event: string, run: () => void) => event === "pagehide" && leaving.push(run),
  },
  document: { visibilityState: "visible", addEventListener() {} },
})

const { BridgeClient } = await import("../src/bridge.ts")
const { AppModel } = await import("../src/model.ts")
const { followNarrowView, narrowTo, narrowView, openNarrowView } = await import("../src/panels/panel-layout.ts")
const { keptPanel, openFile } = await import("../src/panels/panel-state.ts")
const { followPhonePlace } = await import("../src/panels/phone-place.ts")
const { chatOnScreen, noteChatOpen, noteCrash } = await import("../src/rail/phone-return.ts")
const { backToTasks, enterWorkspace, narrowPane } = await import("../src/shell/layout.ts")
const { newSession, page } = await import("../src/ui.ts")

const client = new BridgeClient("ws://test", "test")
client.conn.set({ state: "open", hello: null, failures: 0 })
let push: (data: unknown) => void = () => {}
client.request = (() => new Promise(() => {})) as never
client.on = ((event: string, listen: (data: unknown) => void) => {
  if (event === "tasks") push = listen
  return () => {}
}) as never
const model = new AppModel(client)
model.onSelect = enterWorkspace
newSession.subscribe(() => newSession.get() && enterWorkspace())
if (cached) model.tasks.set({ tasks: ["A", "B", "OLD"].map((id) => ({ id })), archived: [], attention: [] } as never)
let last = model.selection.get()
openNarrowView(last.taskId, last.tabId)
model.selection.subscribe(() => {
  const next = model.selection.get()
  followNarrowView(last, next)
  last = next
})
followPhonePlace(model)
const linked = new URLSearchParams(search).get("task")
if (linked) model.selectWhenListed(linked)
const opened = narrowPane.get()
const list = (tasks: readonly unknown[]) => push({ tasks, archived: [], attention: [] })
list(live)

const does: Record<string, (...args: never[]) => void> = {
  tap: (id: string) => model.select(id, "tab-1"),
  view: (id: string, view: "files") => narrowTo(id, view),
  file: (id: string, path: string) => openFile(id, path),
  back: () => backToTasks(),
  crash: () => noteCrash(),
  lists: (tasks: readonly unknown[]) => list(tasks),
}
let died = false
for (const [name, ...args] of steps) {
  if (name === "dies") died = true
  else does[name]?.(...(args as never[]))
}
const { taskId } = model.selection.get()
const chat = chatOnScreen({
  pane: narrowPane.get(),
  page: page.get(),
  group: null,
  composing: newSession.get() !== null,
  task: taskId,
  listed: true,
})
if (chat !== "unknown") noteChatOpen(chat)
if (!died) for (const run of leaving) run()

const column = taskId ? keptPanel(taskId).columns.find((col) => col.kind === "browser") : undefined
const tab = column?.kind === "browser" ? column.tabs.find((one) => one.id === column.active) : undefined
console.log(
  JSON.stringify({
    own: [...thisTab],
    shared: [...everyTab],
    shown: { opened, pane: narrowPane.get(), session: taskId, view: narrowView.get(), file: tab?.urls[tab.at] ?? null },
  }),
)
process.exit(0)

export {}
