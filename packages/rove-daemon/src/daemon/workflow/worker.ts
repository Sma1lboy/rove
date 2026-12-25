import { AsyncLocalStorage } from "node:async_hooks"
import { createHash } from "node:crypto"
import { Worker } from "node:worker_threads"
import {
  WORKFLOW_ASKS_MAX,
  WORKFLOW_CALLS_MAX,
  WORKFLOW_ITEMS_MAX,
  type WorkerMessage,
  type WorkerOrder,
  type WorkflowCall,
  type WorkflowLimits,
} from "../contracts/workflow-contracts.ts"
import { isAfter } from "./call-path.ts"
import { plainJson, readAgent, readQuestion, tighten } from "./call-spec.ts"

const CLOCK_READS_MAX = 10_000
const ERROR_TEXT_MAX = 4_000
const NOTES_MAX = 10_000
const NOTE_TEXT_MAX = 2_000
const DAEMON_CHECK_MS = 1_000

interface Scope {
  readonly path: string
  calls: number
  reads: number
}

interface Handle {
  readonly step: string
}

type Script = () => Promise<unknown>
type ScriptBuilder = new (body: string) => Script

const AsyncFunction = (async () => {}).constructor as ScriptBuilder

export function compileWorkflow(script: string): Script {
  return new AsyncFunction(`"use strict";\n${script}\n`)
}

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
  (err instanceof Error ? (err.stack ?? err.message) : String(err)).slice(0, ERROR_TEXT_MAX)

class Replay {
  private readonly scopes = new AsyncLocalStorage<Scope>()
  private readonly settled = new Map<string, { done: Promise<unknown>; settle: (value: unknown) => void }>()
  private readonly used = new Set<string>()
  private readonly clock: Map<string, number>
  private limits: WorkflowLimits
  private title: string | undefined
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
    const result = await this.scopes.run({ path: "", calls: 0, reads: 0 }, main)
    for (let known = -1; known !== this.settled.size; ) {
      known = this.settled.size
      await Promise.all([...this.settled.values()].map((entry) => entry.done))
    }
    return plainJson(result) ?? null
  }

  take(order: Exclude<WorkerOrder, { t: "init" }>): void {
    if (order.t === "settled") {
      this.settled.get(order.key)?.settle(order.value)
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
        this.limits = tighten(before, asked)
        if (this.limits.parallel !== before.parallel || this.limits.agents !== before.agents)
          this.send({ t: "budget", limits: this.limits })
        return this.limits
      },
      agent: (engine: unknown, work: unknown): Handle => {
        const agent = readAgent(engine, work)
        if (this.full) throw this.limitReached()
        this.agents += 1
        return Object.freeze({ step: this.call({ kind: "agent", agent }) })
      },
      wait: async (handle: Handle | undefined) => {
        const entry = this.settled.get(handle?.step ?? "")
        if (!entry) throw new TypeError("wait takes what agent() returned")
        return entry.done
      },
      ask: async (question: unknown, options: unknown) => {
        if (this.asks >= WORKFLOW_ASKS_MAX) throw new RangeError(`a run asks at most ${WORKFLOW_ASKS_MAX} questions`)
        this.asks += 1
        const key = this.call({ kind: "ask", ask: readQuestion(question, options) })
        return this.settled.get(key)?.done
      },
      parallel: (items: unknown, fn: unknown) => this.parallel(items, fn),
      pipe: (value: unknown, steps: unknown) => this.pipe(value, steps),
      phase: (title: unknown) => {
        this.title = String(title).slice(0, NOTE_TEXT_MAX)
        this.note({ t: "phase", title: this.title })
      },
      log: (text: unknown) => this.note({ t: "log", text: String(text).slice(0, NOTE_TEXT_MAX) }),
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
    if (this.clock.size >= CLOCK_READS_MAX)
      throw new Error(`the script read the clock or Math.random() more than ${CLOCK_READS_MAX} times`)
    const value = read()
    this.clock.set(key, value)
    this.send({ t: "clock", key, value })
    return value
  }

  private note(message: WorkerMessage): void {
    this.notes += 1
    if (this.notes <= NOTES_MAX) this.send(message)
  }

  private limitReached(): Error {
    return new Error(`the run reached its limit of ${this.limits.agents} agent() calls`)
  }

  private next(): string {
    const scope = this.scopes.getStore()
    if (!scope) throw new Error("workflow calls only work inside the script's own async flow")
    if (this.calls >= WORKFLOW_CALLS_MAX)
      throw new RangeError(`a run makes at most ${WORKFLOW_CALLS_MAX} workflow calls`)
    this.calls += 1
    scope.calls += 1
    scope.reads = 0
    return join(scope.path, scope.calls)
  }

  private call(call: WorkflowCall): string {
    const key = this.next()
    const over = call.kind === "agent" && this.agents > this.limits.agents
    if (call.kind !== "group" && !over) {
      let settle: (value: unknown) => void = () => {}
      const done = new Promise<unknown>((resolve) => {
        settle = resolve
      })
      this.settled.set(key, { done, settle })
    }
    this.send({
      t: "step",
      key,
      print: printOf(call),
      call,
      ...(over ? { over } : {}),
      ...(this.title ? { phase: this.title } : {}),
    })
    if (over) {
      this.full = true
      throw this.limitReached()
    }
    return key
  }

  private async parallel(items: unknown, fn: unknown): Promise<unknown[]> {
    if (!Array.isArray(items) || typeof fn !== "function") throw new TypeError("parallel takes a list and a function")
    if (items.length > WORKFLOW_ITEMS_MAX)
      throw new RangeError(`parallel takes at most ${WORKFLOW_ITEMS_MAX} items, got ${items.length}`)
    const key = this.call({ kind: "group", count: items.length })
    const out = new Array<unknown>(items.length)
    let failed: { readonly err: unknown } | undefined
    let at = 0
    const lane = async (): Promise<void> => {
      while (at < items.length && !failed) {
        const n = at++
        try {
          out[n] = await this.scopes.run({ path: `${key}[${n}]`, calls: 0, reads: 0 }, () => fn(items[n], n))
        } catch (err) {
          failed ??= { err }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(this.limits.parallel, items.length) }, lane))
    if (failed) throw failed.err
    return out
  }

  private async pipe(value: unknown, steps: unknown): Promise<unknown> {
    if (!Array.isArray(steps) || steps.some((step) => typeof step !== "function"))
      throw new TypeError("pipe takes a value and a list of functions")
    if (steps.length > WORKFLOW_ITEMS_MAX)
      throw new RangeError(`pipe takes at most ${WORKFLOW_ITEMS_MAX} functions, got ${steps.length}`)
    const key = this.call({ kind: "group", count: steps.length })
    let current = value
    for (const [i, step] of steps.entries()) {
      current = await this.scopes.run({ path: `${key}.${i + 1}`, calls: 0, reads: 0 }, () => step(current))
    }
    return current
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
  if (process.platform !== "win32") {
    try {
      process.kill(-process.pid, "SIGKILL")
    } catch {}
  }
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
  const fail = (err: unknown): void => send({ t: "failed", error: errorText(err) })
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
