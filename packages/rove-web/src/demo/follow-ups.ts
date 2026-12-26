type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const STORE = "rove.demo.live"
const lives = new Map<string, Obj>()
let loaded = false

const keyOf = (taskId: string, tabId: string): string => `${taskId}::${tabId}`
const isObj = (v: Json | undefined): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v)

function ready(): void {
  if (loaded) return
  loaded = true
  if (typeof sessionStorage === "undefined") return
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE) ?? "{}") as Record<string, Json>
    for (const [key, live] of Object.entries(raw)) if (isObj(live)) lives.set(key, live)
  } catch {}
}

function persist(): void {
  if (typeof sessionStorage === "undefined") return
  try {
    sessionStorage.setItem(STORE, JSON.stringify(Object.fromEntries(lives)))
  } catch {}
}

const waitingOf = (live: Obj | null | undefined): Obj[] => {
  const raw = live?.followUpsWaiting
  if (!Array.isArray(raw)) return []
  return raw.flatMap((one): Obj[] => {
    if (!isObj(one) || typeof one.id !== "string" || typeof one.text !== "string") return []
    return [one.sending === true ? { id: one.id, text: one.text, sending: true } : { id: one.id, text: one.text }]
  })
}

const tookOf = (live: Obj | null | undefined): Json[] => (Array.isArray(live?.took) ? live.took : [])

const base = (): Obj => ({
  engine: "claude",
  working: true,
  followUps: true,
  followUpsKept: true,
  defersCards: true,
  compacting: false,
  mode: "default",
  modes: [],
  text: "",
  settled: "",
  tool: null,
  ask: null,
  followUpsWaiting: [],
  took: [],
})

export const liveOf = (taskId: string, tabId: string): Obj | null => {
  ready()
  return lives.get(keyOf(taskId, tabId)) ?? null
}

export const putLive = (taskId: string, tabId: string, live: Obj): void => {
  ready()
  lives.set(keyOf(taskId, tabId), live)
  persist()
}

export function demoFollowUps(op: string, args: Obj): Json | undefined {
  ready()
  const taskId = typeof args.taskId === "string" ? args.taskId : ""
  const tabId = typeof args.tabId === "string" ? args.tabId : ""
  if (op === "live.subscribe") return { live: liveOf(taskId, tabId), at: Date.now() }
  if (op === "live.unsubscribe") return {}
  const key = keyOf(taskId, tabId)
  if (op === "tab.send" && args.followUp === true) {
    const token = typeof args.once === "string" && args.once !== "" ? args.once : `f-${Date.now()}`
    const cur = lives.get(key) ?? base()
    lives.set(key, {
      ...cur,
      followUpsWaiting: [...waitingOf(cur), { id: token, text: String(args.prompt ?? "") }],
      took: [...tookOf(cur), { id: token }],
    })
    persist()
    return { delivered: true, followUp: token }
  }
  if (op === "tab.interrupt" && typeof args.followUp === "string") {
    const cur = lives.get(key)
    const waiting = waitingOf(cur)
    const item = waiting.find((one) => one.id === args.followUp)
    if (!cur || !item) return { sending: false, reason: "not-found" }
    if (item.sending === true) return { sending: false, reason: "sending" }
    lives.set(key, {
      ...cur,
      followUpsWaiting: [{ ...item, sending: true }, ...waiting.filter((one) => one !== item)],
    })
    persist()
    return { sending: true }
  }
  if (op === "queue.cancel" && args.followUp === true) {
    const cur = lives.get(key)
    const waiting = waitingOf(cur)
    const item = waiting.find((one) => one.id === args.id)
    if (!cur || !item) return { cancelled: false, reason: "not-found" }
    if (item.sending === true) return { cancelled: false, reason: "sending" }
    lives.set(key, { ...cur, followUpsWaiting: waiting.filter((one) => one !== item) })
    persist()
    return { cancelled: true }
  }
  return undefined
}

export const demoLiveHooks = { liveOf, putLive }
