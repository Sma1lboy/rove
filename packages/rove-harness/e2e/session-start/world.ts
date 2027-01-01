export const PROMPT = "The importer drops lines and rent is missing from the total. Find out why, fix it and add a test."
export const REPLY = "Found it: the parser skips a row when its note has a comma."

export interface World {
  readonly lag: number
  readonly folder: number
  readonly engine: number
  readonly fail?: "before" | "after" | "signIn"
  readonly ownIds?: boolean
}

export const KEPT_WORLD = "walk.world"

export function slowHost({ world, reply, kept }: { world: World; reply: string; kept: string }): void {
  type Json = Record<string, unknown>
  interface Made extends Json {
    readonly id: string
    readonly prompt: string
    readonly at: number
    readonly kind: "task" | "dir"
    readonly engine: string
    readonly groupId?: string
    readonly title: string
    asked: number
    reply?: number
  }
  const SLEEPS = "T-SETUP"
  const now = () => Date.now()
  const load = (): Made[] => JSON.parse(sessionStorage.getItem(kept) ?? "[]")
  let made = load()
  const save = () => sessionStorage.setItem(kept, JSON.stringify(made))
  const sent: Json[] = JSON.parse(sessionStorage.getItem(`${kept}.sent`) ?? "[]")
  Reflect.set(window, "__sent", sent)
  const ready = (one: Made) => one.asked + (one.kind === "task" ? world.folder : 0)
  const up = (one: Made) => ready(one) + world.engine
  const names: Record<string, string> = { claude: "Claude", codex: "Codex" }
  const row = (one: Made, i: number): Json => ({
    id: one.id,
    title: one.title,
    label: one.title,
    branch: one.kind === "task" && now() >= ready(one) ? `rove/${one.id.slice(-4)}` : "",
    repo: "/work/payments-api",
    kind: one.kind,
    status: "backlog",
    group: "working",
    rank: 900 + i,
    order: 900 + i,
    activity: null,
    rowStatus: now() >= up(one) ? { kind: "running", state: "running", since: up(one) } : { kind: "idle", since: one.at },
    engine: { id: one.engine, name: names[one.engine] ?? one.engine, protocol: one.engine },
    pr: null,
    report: null,
    deleting: false,
    createdAt: new Date(one.at).toISOString(),
    updatedAt: new Date(one.at).toISOString(),
    ...(one.groupId ? { groupId: one.groupId } : {}),
    ...(one.far ? { workspaceOn: one.far } : {}),
    ...(now() >= ready(one) ? { workspace: `/w/${one.id}` } : { noWorktree: true }),
  })
  const tabs = (one: Made): Json[] => {
    if (!one.prompt || now() < ready(one)) return []
    const failed = world.fail === "signIn" && broken() && now() >= up(one)
    return [
      {
        id: "tab-1",
        kind: "engine",
        title: null,
        engineName: names[one.engine],
        engineProtocol: one.engine,
        conversation: null,
        alive: true,
        engineAlive: now() >= up(one) && !failed,
        ...(failed
          ? { exit: { code: 1, signal: null, failure: { cause: "signIn", engine: "Claude", fix: "claude login" } } }
          : {}),
      },
    ]
  }
  const chat = (one: Made): Json => {
    if (now() < up(one) || broken()) return { source: "terminal", vendor: one.engine, running: false, terminal: { live: true, tail: [] } }
    const said = (role: string, text: string, at: number) => ({
      role,
      timestamp: new Date(at).toISOString(),
      blocks: [{ type: "text", text }],
    })
    const messages = [said("user", one.prompt, up(one))]
    const more = sent.filter((send) => send.taskId === one.id).map((send) => said("user", String(send.prompt), Number(send.at)))
    if (one.reply && now() >= one.reply) messages.push(said("assistant", reply, one.reply))
    messages.push(...more)
    return {
      source: "history",
      vendor: one.engine,
      running: true,
      cursor: `c${messages.length}`,
      history: { totalMessages: messages.length, limited: false, messages },
    }
  }
  const broken = () => world.fail !== undefined && Reflect.get(window, "__mended") !== true
  const titleOf = (prompt: string) => prompt.split(/\s+/).slice(0, 8).join(" ").slice(0, 50)
  let count = 0
  const fresh = () => `01WALK${String(now()).slice(-10)}${String(++count).padStart(10, "0")}`

  let inner: { WebSocket: new () => WebSocket } | undefined
  const wrap = (relay: { WebSocket: new () => WebSocket }) =>
    class {
      static readonly OPEN = 1
      onopen: ((ev: Event) => void) | null = null
      onmessage: ((ev: { data: string }) => void) | null = null
      onclose: ((ev: Event) => void) | null = null
      private readonly real = new relay.WebSocket()
      private readonly timers: number[] = []
      private readonly lists = new Set<number>()
      constructor() {
        this.real.onopen = (ev) => this.onopen?.(ev)
        this.real.onmessage = (ev) => this.hear(String(ev.data))
        this.real.onclose = (ev) => this.onclose?.(ev)
        for (const one of made) this.follow(one)
      }
      get readyState() {
        return this.real.readyState
      }
      close() {
        for (const timer of this.timers) clearTimeout(timer)
        this.real.close()
      }
      private later(ms: number, run: () => void) {
        this.timers.push(window.setTimeout(run, Math.max(0, ms)))
      }
      private say(frame: Json) {
        this.later(world.lag, () => this.onmessage?.({ data: JSON.stringify(frame) }))
      }
      private hear(raw: string) {
        const frame = JSON.parse(raw)
        const list = frame.event === "tasks" ? frame.data : frame.ok && this.lists.has(frame.id) ? frame.result : null
        if (!list) return this.onmessage?.({ data: raw })
        const patched = { ...list, tasks: [...list.tasks, ...made.map(row)] }
        const next = frame.event ? { ...frame, data: patched } : { ...frame, result: patched }
        this.onmessage?.({ data: JSON.stringify(next) })
      }
      private rows() {
        const demo = Reflect.get(window, "__roveDemo")
        const base = demo.answer("tasks.subscribe", {})
        this.say({ event: "tasks", data: { ...base, tasks: [...base.tasks, ...made.map(row)] } })
      }
      private follow(one: Made) {
        const { asked } = one
        this.later(60, () => this.rows())
        this.later(ready(one) - now() + 20, () => {
          this.rows()
          this.say({ event: "tabs", data: { taskIds: [one.id] } })
        })
        this.later(up(one) - now() + 20, () => {
          this.rows()
          this.say({ event: "tabs", data: { taskIds: [one.id] } })
          this.told(one)
        })
        this.later(up(one) + 1500 - now(), () => {
          if (one.reply || one.asked !== asked || broken()) return
          one.reply = now()
          save()
          this.told(one)
        })
      }
      private told(one: Made) {
        if (broken()) return
        for (const tab of [{}, { tab: "tab-1" }])
          this.say({ event: "transcript.update", data: { taskId: one.id, ...tab, reset: true, ...chat(one) } })
      }
      send(raw: string) {
        const { id, op, args = {} } = JSON.parse(raw)
        const answer = (result: unknown, after = 0) => this.later(world.lag + after, () => this.say({ id, ok: true, result }))
        const refuse = (error: Json, after = 0) => this.later(world.lag + after, () => this.say({ id, ok: false, error }))
        if (op === "tasks.subscribe") this.lists.add(id)
        const mine = (taskId: unknown) => made.find((one) => one.id === taskId)
        if (op === "task.spawn" || op === "task.openCheckout" || op === "task.openScratch") {
          this.later(world.lag, () => {
            const ids: string[] = args.ids && !world.ownIds ? String(args.ids).split(",") : []
            const engines = args.agents ? String(args.agents).split(",").map((one) => one.split(":")[0]) : [args.engine ?? "claude"]
            if (world.fail === "before" && broken())
              return void this.later(700, () =>
                this.say({ id, ok: false, error: { code: "CREATE_FAILED", message: "No space left for a new folder" } }),
              )
            const taken = ids.filter((one) => mine(one))
            if (taken.length) return this.say({ id, ok: false, error: { code: "CREATE_FAILED", message: `TASK_EXISTS: ${taken}` } })
            const first = ids[0] ?? fresh()
            const batch = engines.map((engine, i): Made => ({
              id: ids[i] ?? (i ? fresh() : first),
              prompt: op === "task.spawn" ? String(args.prompt) : "",
              title: `${titleOf(String(args.prompt ?? args.title))}`,
              at: now(),
              asked: now(),
              kind: op === "task.spawn" && !args.noWorktree ? "task" : "dir",
              engine: String(engine),
              ...(engines.length > 1 ? { groupId: first } : {}),
              ...(args.machine ? { far: args.machine } : {}),
            }))
            made = [...made, ...batch]
            save()
            for (const one of batch) this.follow(one)
            const reply = op === "task.spawn" ? { taskIds: batch.map((one) => one.id), ...(engines.length > 1 ? { groupId: first } : {}) } : { taskId: first }
            const done = op !== "task.spawn" ? 30 : broken() ? up(batch[0] as Made) - now() + 100 : ready(batch[0] as Made) - now() + 150
            this.later(done, () =>
              world.fail === "signIn" && op === "task.spawn"
                ? this.say({ id, ok: false, error: { code: "SESSION_FAILED", message: "Claude is not signed in", taskId: first, tabId: "tab-1", failure: { cause: "signIn", engine: "Claude", fix: "claude login" } } })
                : this.say({ id, ok: true, result: reply }),
            )
          })
          return
        }
        if (op === "verify.verdicts") return answer({ verdicts: {} })
        if (args.taskId === SLEEPS && op === "task.tabs") return answer({ tabs: [] })
        if (args.taskId === SLEEPS && op === "task.ensureWorktree")
          return world.fail === "before" && broken()
            ? refuse({ code: "WORKTREE_FAILED", message: "No space left for a new folder" }, 1500)
            : answer({ worktreePath: "/w/setup" }, 1500)
        const one = mine(args.taskId)
        if (op === "tasks.tabs" && Array.isArray(args.taskIds) && args.taskIds.some((each: string) => mine(each) || each === SLEEPS)) {
          const demo = Reflect.get(window, "__roveDemo")
          return this.later(world.lag, () => {
            const rest = demo.answer("tasks.tabs", { taskIds: args.taskIds.filter((each: string) => !mine(each) && each !== SLEEPS) })
            const own = Object.fromEntries(made.filter((each) => args.taskIds.includes(each.id)).map((each) => [each.id, tabs(each)]))
            this.say({ id, ok: true, result: { tabsByTask: { ...rest.tabsByTask, ...(args.taskIds.includes(SLEEPS) ? { [SLEEPS]: [] } : {}), ...own } } })
          })
        }
        if (!one) {
          if (typeof args.taskId === "string" && /^01[0-9A-Z]{24}$/.test(args.taskId)) {
            const asked = Reflect.get(window, "__tooEarly") ?? []
            if (op === "ui.viewing") return answer({})
            Reflect.set(window, "__tooEarly", [...asked, op])
            return refuse({ code: "TASK_NOT_FOUND", message: `no task ${args.taskId}` })
          }
          return this.later(world.lag * 2, () => this.real.send(raw))
        }
        if (op === "task.tabs") return this.later(world.lag, () => this.say({ id, ok: true, result: { tabs: tabs(one) } }))
        if (op === "output.read") return this.later(world.lag, () => this.say({ id, ok: true, result: chat(one) }))
        if (op === "tab.new") {
          if (world.fail === "after" && broken())
            return refuse({ code: "ENGINE_ADMISSION_BUSY", message: "Too many agents are starting", taskId: one.id }, 600)
          Object.assign(one, { prompt: String(args.prompt), asked: now() + world.lag })
          save()
          this.later(world.lag, () => this.follow(one))
          return answer({ tabId: "tab-1" }, 150)
        }
        if (op === "tab.send") {
          sent.push({ taskId: one.id, prompt: args.prompt, at: now() })
          sessionStorage.setItem(`${kept}.sent`, JSON.stringify(sent))
          this.later(world.lag + 200, () => this.told(one))
          return answer({ delivered: true }, 100)
        }
        if (op === "transcript.subscribe") {
          this.later(world.lag, () => this.told(one))
          return answer({ streaming: true })
        }
        if (op === "task.ensureWorktree") return answer({ worktreePath: `/w/${one.id}` }, world.folder)
        return this.later(world.lag * 2, () => this.real.send(raw))
      }
    }
  Object.defineProperty(globalThis, "__roveRelay", {
    configurable: true,
    get: () => inner,
    set: (relay) => {
      inner = { ...relay, WebSocket: wrap(relay) as unknown as new () => WebSocket }
    },
  })
}
