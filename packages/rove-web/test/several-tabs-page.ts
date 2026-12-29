type Step = readonly [string, ...unknown[]]
const { shared, own, steps } = (await Bun.stdin.json()) as {
  shared: [string, string][]
  own: [string, string][]
  steps: Step[]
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
  window: { setTimeout: () => 0, innerWidth: 1440, matchMedia: () => ({ matches: false, addEventListener() {} }) },
})

const { BridgeClient } = await import("../src/bridge.ts")
const { AppModel } = await import("../src/model.ts")
const { newBlocks } = await import("../src/blocks/block-model.ts")
const { setBlocks } = await import("../src/blocks/block-state.ts")
const { openFile, panelShown } = await import("../src/panels/panel-state.ts")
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
  layout: (id: string) => setBlocks(id, newBlocks([`term:${id}`])),
  elsewhere: (key: string, value: unknown) => void everyTab.set(key, JSON.stringify(value)),
}
for (const [name, ...args] of steps) does[name]?.(...(args as never[]))

console.log(
  JSON.stringify({
    own: [...thisTab],
    wrote: [...wrote],
    shown: {
      session: model.selection.get().taskId,
      recent: model.visits.get().map((v) => v.taskId),
      rail: railFolded.get(),
      files: SESSIONS.filter((id) => panelShown(id)),
      layouts: Object.keys(JSON.parse(everyTab.get("rove.web.blocks") ?? "{}")).sort(),
    },
  }),
)
process.exit(0)

export {}
