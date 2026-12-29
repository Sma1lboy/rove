import type { Column } from "../src/panels/panel-model.ts"

type Step = readonly [string, ...unknown[]]
const { shared, own, steps, narrow } = (await Bun.stdin.json()) as {
  shared: [string, string][]
  own: [string, string][]
  steps: Step[]
  narrow?: boolean
}

function storage(kept: Map<string, string>, wrote?: Map<string, string | null>) {
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => {
      kept.set(key, value)
      wrote?.set(key, value)
    },
    removeItem: (key: string) => {
      kept.delete(key)
      wrote?.set(key, null)
    },
  }
}
const wrote = new Map<string, string | null>()
const everyTab = new Map(shared)
const thisTab = new Map(own)
Object.assign(globalThis, {
  localStorage: storage(everyTab, wrote),
  sessionStorage: storage(thisTab),
  window: {
    setTimeout: () => 0,
    innerWidth: narrow ? 390 : 1440,
    matchMedia: () => ({ matches: narrow === true, addEventListener() {} }),
  },
})

const { BridgeClient } = await import("../src/bridge.ts")
const { AppModel } = await import("../src/model.ts")
const { newBlocks } = await import("../src/blocks/block-model.ts")
const { setBlocks } = await import("../src/blocks/block-state.ts")
const { hideBrowser, keptPanel, openBrowser, openFile, panelShown, parkedBrowserOf, showPanel } = await import(
  "../src/panels/panel-state.ts"
)
const { browserUrl } = await import("../src/browser/browser-tabs.ts")
const { railFolded } = await import("../src/rail/rail-layout.ts")

const client = new BridgeClient("ws://test", "test")
client.conn.set({ state: "open", hello: null, failures: 0 })
let push: (data: unknown) => void = () => {}
client.request = (() => new Promise(() => {})) as never
client.on = ((event: string, listen: (data: unknown) => void) => {
  if (event === "tasks") push = listen
  return () => {}
}) as never
const model = new AppModel(client)
const SESSIONS = ["A", "B", "OLD"]
const list = (ids: readonly string[]) => push({ tasks: ids.map((id) => ({ id })), archived: [], attention: [] })
list(SESSIONS)

const does: Record<string, (...args: never[]) => void> = {
  select: (id: string) => model.select(id),
  ends: (id: string) => list(SESSIONS.filter((other) => other !== id)),
  rail: (folded: boolean) => railFolded.set(folded),
  file: (id: string) => openFile(id, "README.md"),
  icon: (id: string, kind: "browser" | "diff") => showPanel(id, kind),
  hide: (id: string) => hideBrowser(id),
  visit: (id: string, url: string) => openBrowser(id, url, { newTab: true }),
  layout: (id: string) => setBlocks(id, newBlocks([`term:${id}`])),
  elsewhere: (key: string, value: unknown) => void everyTab.set(key, JSON.stringify(value)),
}
for (const [name, ...args] of steps) does[name]?.(...(args as never[]))

const browserIn = (columns: readonly Column[]) => {
  const col = columns.find((one) => one.kind === "browser")
  return col?.kind === "browser" ? { urls: col.tabs.map(browserUrl), front: col.active } : null
}
const away = parkedBrowserOf("OLD")

console.log(
  JSON.stringify({
    own: [...thisTab],
    wrote: [...wrote],
    shown: {
      session: model.selection.get().taskId,
      recent: model.visits.get().map((v) => v.taskId),
      rail: railFolded.get(),
      files: SESSIONS.filter((id) => panelShown(id)),
      old: keptPanel("OLD").columns.map((col) => (col.kind === "diff" ? `diff:${col.path}` : col.kind)),
      pages: browserIn(keptPanel("OLD").columns),
      hidden: browserIn(away ? [away] : []),
      layouts: Object.keys(JSON.parse(everyTab.get("rove.web.blocks") ?? "{}")).sort(),
    },
  }),
)
process.exit(0)
