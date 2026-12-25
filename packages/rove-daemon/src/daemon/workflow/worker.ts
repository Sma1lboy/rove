import { AsyncLocalStorage } from "node:async_hooks"
import { createHash } from "node:crypto"
import { Worker } from "node:worker_threads"
import {
  WORKFLOW_ASKS_MAX,
  WORKFLOW_CALLS_MAX,
  WORKFLOW_CLOCK_MAX,
  WORKFLOW_ITEMS_MAX,
  type WorkerMessage,
  type WorkerOrder,
  type WorkflowAgent,
  type WorkflowCall,
  type WorkflowLimits,
} from "../contracts/workflow-contracts.ts"
import { isAfter } from "./call-path.ts"
import { type StepNames, plainJson, readAgent, readDirectAgent, readMeta, readQuestion, tighten } from "./call-spec.ts"
import { messageOf } from "./host.ts"
import { compileWorkflow } from "./script.ts"
import { killGroup } from "./worker-link.ts"

const ERROR_TEXT_MAX = 4_000
const NOTES_MAX = 10_000
const NOTE_TEXT_MAX = 2_000
const DAEMON_CHECK_MS = 1_000

interface Scope {
  readonly path: string
  calls: number
  reads: number
  title?: string
}

interface Outcome {
  readonly value: unknown
  readonly error?: string
}

type AnyFunction = (...given: unknown[]) => unknown
type InScope = (place: string, fn: () => unknown) => Promise<unknown>

interface Handle {
  readonly step: string
}

const isFunction = (value: unknown): value is AnyFunction => typeof value === "function"

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (!value || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, inner]) => [key, sorted(inner)]),
  )
}

const printOf = (call: WorkflowCall): string =>
  createHash("sha256")
    .update(JSON.stringify(sorted(call)))
    .digest("hex")
    .slice(0, 32)

const join = (path: string, n: number): string => (path ? `${path}.${n}` : String(n))

const errorText = (err: unknown): string =>
  ((err instanceof Error && err.stack) || messageOf(err)).slice(0, ERROR_TEXT_MAX)

class Replay {
  private readonly scopes = new AsyncLocalStorage<Scope>()
  private readonly settled = new Map<string, PromiseWithResolvers<Outcome>>()
  private readonly finals = new WeakSet<object>()
  private readonly failures = new WeakMap<object, string>()
  private readonly used = new Set<string>()
  private readonly clock: Map<string, number>
  private limits: WorkflowLimits
  private agents = 0
  private full = false
  private asks = 0
  private calls = 0
  private notes = 0

  constructor(
    init: Extract<WorkerOrder, { t: "init" }>,
    private readonly send: (message: WorkerMessage) => void,
  ) {
    this.clock = new Map(Object.entries(init.clock))
    this.limits = init.limits
  }

  async run(script: string): Promise<unknown> {
    const main = compileWorkflow(script)
    const describe = (meta: unknown): void => this.send({ t: "meta", meta: readMeta(meta) })
    const workflow = {
      set meta(value: unknown) {
        describe(value)
      },
    }
    const result = await this.scopes.run({ path: "", calls: 0, reads: 0 }, () => main(workflow))
    for (let known = -1; known !== this.settled.size; ) {
      known = this.settled.size
      await Promise.all([...this.settled.values()].map(({ promise }) => promise))
    }
    return plainJson(result) ?? null
  }

  take(order: Exclude<WorkerOrder, { t: "init" }>): void {
    if (order.t === "settled") {
      this.settled.get(order.key)?.resolve(order)
      return
    }
    const keys = [...this.clock.keys()].filter((key) => {
      const at = key.slice(0, key.indexOf("@"))
      return !this.used.has(key) && (at === order.key || isAfter(at, order.key))
    })
    for (const key of keys) this.clock.delete(key)
    if (keys.length > 0) this.send({ t: "unclock", keys })
  }

  globals(args: unknown): Record<string, unknown> {
    return {
      args,
      budget: (asked: unknown) => {
        const before = this.limits
        this.limits = this.reading(() => tighten(before, asked))
        if (this.limits.parallel !== before.parallel || this.limits.agents !== before.agents)
          this.send({ t: "budget", limits: this.limits })
        return this.limits
      },
      agent: (first: unknown, second: unknown): Handle | Promise<unknown> => {
        if (typeof first === "string") return this.direct(first, second)
        const agent = this.reading(() => readAgent(first, second))
        return Object.freeze({ step: this.startAgent(agent) })
      },
      wait: async (handle: Handle | undefined) => {
        const entry = this.settled.get(handle?.step ?? "")
        if (!entry)
          throw this.final(
            new TypeError("wait takes the handle of agent({ engine }, { prompt }); agent(prompt) only needs await"),
          )
        return (await entry.promise).value
      },
      ask: async (question: unknown, options: unknown) => {
        if (this.asks >= WORKFLOW_ASKS_MAX)
          throw this.final(new RangeError(`a run asks at most ${WORKFLOW_ASKS_MAX} questions`))
        this.asks += 1
        const key = this.call({ kind: "ask", ask: this.reading(() => readQuestion(question, options)) })
        return (await this.settled.get(key)?.promise)?.value
      },
      parallel: (items: unknown, fn: unknown) => this.parallel(items, fn),
      pipe: (value: unknown, steps: unknown) => this.pipe(value, steps),
      pipeline: (items: unknown, ...stages: unknown[]) => this.pipeline(items, stages),
      phase: (given: unknown) => {
        const title = String(given).slice(0, NOTE_TEXT_MAX)
        const scope = this.scopes.getStore()
        if (scope) scope.title = title
        this.note({ t: "phase", title })
      },
      log: (text: unknown) => this.log(String(text)),
      Date: this.date(),
    }
  }

  recorded(read: () => number): number {
    const scope = this.scopes.getStore()
    if (!scope) return read()
    const key = `${join(scope.path, scope.calls)}@${scope.reads++}`
    const known = this.clock.get(key)
    this.used.add(key)
    if (known !== undefined) return known
    if (this.clock.size >= WORKFLOW_CLOCK_MAX)
      throw this.final(new Error(`the script read the clock or Math.random() more than ${WORKFLOW_CLOCK_MAX} times`))
    const value = read()
    this.clock.set(key, value)
    this.send({ t: "clock", key, value })
    return value
  }

  private note(message: WorkerMessage): void {
    this.notes += 1
    if (this.notes <= NOTES_MAX) this.send(message)
  }

  private log(text: string): void {
    this.note({ t: "log", text: text.slice(0, NOTE_TEXT_MAX) })
  }

  private final<T extends Error>(err: T): T {
    this.finals.add(err)
    return err
  }

  failedStepOf(err: unknown): string | undefined {
    const seen = new Set<unknown>()
    for (let at = err; at instanceof Error && !seen.has(at); at = at.cause) {
      const step = this.failures.get(at)
      if (step !== undefined) return step
      seen.add(at)
    }
    return undefined
  }

  private isFinal(err: unknown): boolean {
    return typeof err === "object" && err !== null && this.finals.has(err)
  }

  private reading<T>(read: () => T): T {
    try {
      return read()
    } catch (err) {
      throw err instanceof Error ? this.final(err) : err
    }
  }

  private limitReached(): Error {
    return this.final(new Error(`the run reached its limit of ${this.limits.agents} agent() calls`))
  }

  private startAgent(agent: WorkflowAgent, names: StepNames = {}): string {
    if (this.full) throw this.limitReached()
    this.agents += 1
    return this.call({ kind: "agent", agent }, names)
  }

  private direct(prompt: string, options: unknown): Promise<unknown> {
    const { agent, ...names } = this.reading(() => readDirectAgent(prompt, options))
    const step = this.startAgent(agent, names)
    const answer = (async () => {
      const { value, error } = (await this.settled.get(step)?.promise) ?? { value: null }
      if (error === undefined) return (value as { readonly data?: unknown } | null)?.data
      const failure = new Error(`${names.label ?? `step ${step}`}: ${error}`)
      failure.stack = failure.message
      this.failures.set(failure, step)
      throw failure
    })()
    answer.catch(() => {})
    return answer
  }

  private next(): string {
    const scope = this.scopes.getStore()
    if (!scope) throw this.final(new Error("workflow calls only work inside the script's own async flow"))
    if (this.calls >= WORKFLOW_CALLS_MAX)
      throw this.final(new RangeError(`a run makes at most ${WORKFLOW_CALLS_MAX} workflow calls`))
    this.calls += 1
    scope.calls += 1
    scope.reads = 0
    return join(scope.path, scope.calls)
  }

  private call(call: WorkflowCall, { label, phase = this.scopes.getStore()?.title }: StepNames = {}): string {
    const key = this.next()
    const over = call.kind === "agent" && this.agents > this.limits.agents
    if (call.kind !== "group" && !over) this.settled.set(key, Promise.withResolvers())
    this.send({ t: "step", key, print: printOf(call), call, over: over || undefined, phase: phase || undefined, label })
    if (over) {
      this.full = true
      throw this.limitReached()
    }
    return key
  }

  private async branches(
    count: number,
    body: (n: number) => Promise<unknown>,
    nameOf?: (n: number) => string,
  ): Promise<unknown[]> {
    const out = new Array<unknown>(count)
    let failed: { readonly err: unknown } | undefined
    let at = 0
    const lane = async (): Promise<void> => {
      while (at < count && !failed) {
        const n = at++
        try {
          out[n] = await body(n)
        } catch (err) {
          if (nameOf && !this.isFinal(err)) {
            out[n] = null
            this.log(`${nameOf(n)} gave null: ${messageOf(err)}`)
          } else failed ??= { err }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(this.limits.parallel, count) }, lane))
    if (failed) throw failed.err
    return out
  }

  private group(count: number): { readonly key: string; readonly inside: InScope } {
    const key = this.call({ kind: "group", count })
    const title = this.scopes.getStore()?.title
    return {
      key,
      inside: (place, fn) => this.scopes.run({ path: `${key}${place}`, calls: 0, reads: 0, title }, async () => fn()),
    }
  }

  private async parallel(items: unknown, fn: unknown): Promise<unknown[]> {
    const jobs = fn === undefined
    if (!Array.isArray(items) || !(jobs ? items.every(isFunction) : isFunction(fn)))
      throw this.final(
        new TypeError("parallel takes a list of functions, as in [() => agent(…)], or a list and a function"),
      )
    if (items.length > WORKFLOW_ITEMS_MAX)
      throw this.final(new RangeError(`parallel takes at most ${WORKFLOW_ITEMS_MAX} items, got ${items.length}`))
    const { key, inside } = this.group(items.length)
    if (!jobs) return this.branches(items.length, (n) => inside(`[${n}]`, () => (fn as AnyFunction)(items[n], n)))
    return this.branches(
      items.length,
      (n) => inside(`[${n}]`, items[n]),
      (n) => `parallel ${key}, entry ${n + 1}`,
    )
  }

  private async pipeline(items: unknown, stages: readonly unknown[]): Promise<unknown[]> {
    if (!Array.isArray(items) || stages.length === 0 || !stages.every(isFunction))
      throw this.final(new TypeError("pipeline takes a list and one or more functions"))
    const most = Math.max(items.length, stages.length)
    if (most > WORKFLOW_ITEMS_MAX)
      throw this.final(
        new RangeError(`pipeline takes at most ${WORKFLOW_ITEMS_MAX} items and as many stages, got ${most}`),
      )
    const { key, inside } = this.group(items.length)
    const reached = new Map<number, number>()
    const flow = (n: number): Promise<unknown> =>
      this.chain(items[n], stages, (stage, s, value) => {
        reached.set(n, s)
        return inside(`[${n}].${s}`, () => stage(value, items[n], n))
      })
    return this.branches(items.length, flow, (n) => `pipeline ${key}, item ${n + 1}, stage ${reached.get(n)}`)
  }

  private async pipe(value: unknown, steps: unknown): Promise<unknown> {
    if (!Array.isArray(steps) || !steps.every(isFunction))
      throw this.final(new TypeError("pipe takes a value and a list of functions"))
    if (steps.length > WORKFLOW_ITEMS_MAX)
      throw this.final(new RangeError(`pipe takes at most ${WORKFLOW_ITEMS_MAX} functions, got ${steps.length}`))
    const { inside } = this.group(steps.length)
    return this.chain(value, steps, (step, s, before) => inside(`.${s}`, () => step(before)))
  }

  private async chain(
    first: unknown,
    steps: readonly AnyFunction[],
    run: (step: AnyFunction, place: number, value: unknown) => Promise<unknown>,
  ): Promise<unknown> {
    let value = first
    for (const [i, step] of steps.entries()) value = await run(step, i + 1, value)
    return value
  }

  private date(): DateConstructor {
    const real = Date
    const now = () => this.recorded(() => real.now())
    return new Proxy(real, {
      get: (target, key) => (key === "now" ? now : Reflect.get(target, key)),
      apply: () => new real(now()).toString(),
      construct: (target, args, made) => Reflect.construct(target, args.length > 0 ? args : [now()], made),
    })
  }
}

function endOwnGroup(): void {
  killGroup(process.pid)
  process.exit(1)
}

function endWithDaemon(): void {
  const target = process.platform === "win32" ? process.pid : -process.pid
  const watch = `setInterval(() => {
    try { process.kill(${process.ppid}, 0) } catch { process.kill(${target}, "SIGKILL") }
  }, ${DAEMON_CHECK_MS})`
  const guard = new Worker(watch, { eval: true })
  guard.on("error", (err) => process.stderr.write(`the daemon watch stopped: ${errorText(err)}\n`))
  guard.unref()
}

export function runWorkflowWorker(): void {
  if (!process.send) {
    process.stderr.write("the Rove daemon starts this command itself\n")
    process.exitCode = 2
    return
  }
  const send = (message: WorkerMessage): void => {
    process.send?.(message)
  }
  const fail = (err: unknown): void => {
    send({ t: "failed", error: errorText(err), step: replay?.failedStepOf(err) })
  }
  let replay: Replay | undefined
  process.on("disconnect", endOwnGroup)
  endWithDaemon()
  process.on("unhandledRejection", fail)
  process.on("uncaughtException", fail)
  process.on("message", (order: WorkerOrder) => {
    if (order.t !== "init") {
      replay?.take(order)
      return
    }
    const started = new Replay(order, send)
    replay = started
    const random = Math.random
    Object.assign(globalThis, started.globals(order.args))
    Math.random = () => started.recorded(random)
    started.run(order.script).then((result) => send({ t: "done", result }), fail)
  })
  send({ t: "ready" })
}
