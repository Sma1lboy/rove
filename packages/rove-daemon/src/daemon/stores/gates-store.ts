import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import type { AttentionInboxItem } from "../contracts/attention-contracts.ts"
import {
  GATE_CONTEXT_MAX,
  GATE_FORWARD_MAX,
  GATE_FORWARD_SEND,
  GATE_OPTIONS_MAX,
  GATE_QUESTION_MAX,
  GATE_UNDO_MS,
  type Gate,
  type GateAnswerSurface,
  type GateInboxDetail,
  type GateLook,
  type GateOption,
  type GatePress,
  type GateStatus,
  type GateWait,
  type GateWorkflow,
  gateIsHeld,
  gateWaitRetries,
} from "../contracts/gate-contracts.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"

export const MAX_CLOSED_GATES = 200

const GATE_ANSWER_TEXT_MAX = 4000
const OPTION_KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/

interface GatesFile {
  version: 1
  nextId: number
  gates: Gate[]
}

export function defaultGatesStorePath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "gates.json")
}

export interface RaiseGateInput {
  readonly taskId: string
  readonly tabId?: string | null
  readonly deliveryId?: string
  readonly question: string
  readonly options?: readonly GateOption[]
  readonly recommended?: string
  readonly context?: string
  readonly forward?: string
  readonly press?: GatePress
  readonly workflow?: GateWorkflow
  readonly group?: string
  readonly header?: string
  readonly look?: GateLook
  readonly replaces?: string
  readonly approval?: boolean
}

const CARRY_MS = 30_000

export type GateSendEnd = "delivered" | "undelivered" | "unsure"

export interface GateFilter {
  readonly taskId?: string
  readonly status?: GateStatus | "all"
}

function isClosed(gate: Gate): boolean {
  return gate.status === "withdrawn" || (gate.status === "answered" && gate.handoff !== "undelivered")
}

const isWithdrawable = (gate: Gate): boolean =>
  gate.status === "open" || (gate.status === "answered" && gate.handoff === "undelivered")

const isOwed = (gate: Gate): boolean =>
  (gate.status === "answered" || gate.skipped !== undefined) && gate.handoff === "undelivered"

const settledAs = (
  { sending: _sending, unsure: _unsure, wait: _wait, ...gate }: Gate,
  end: GateSendEnd,
  wait?: GateWait,
): Gate => ({
  ...gate,
  handoff: end === "delivered" ? "delivered" : "undelivered",
  ...(end === "unsure" ? { unsure: true } : {}),
  ...(end === "undelivered" && wait ? { wait } : {}),
})

const isHeld = (gate: Pick<Gate, "forward" | "press">): boolean =>
  gate.forward !== undefined || gate.press !== undefined

const norm = (tabId: string | null | undefined): string => tabId ?? "tab-1"

function normalizeGate(value: unknown): Gate | null {
  if (!value || typeof value !== "object") return null
  const g = value as Partial<Gate>
  if (typeof g.id !== "string" || typeof g.taskId !== "string" || typeof g.question !== "string") return null
  if (g.status !== "open" && g.status !== "answered" && g.status !== "withdrawn") return null
  if (typeof g.createdAt !== "string") return null
  const gate: Gate = { ...(g as Gate), tabId: typeof g.tabId === "string" ? g.tabId : null, options: g.options ?? [] }
  return isOwed(gate) && gate.sending ? settledAs(gate, "unsure") : gate
}

async function readStore(path: string): Promise<GatesFile | null> {
  let text: string
  try {
    text = await readFile(path, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, nextId: 1, gates: [] }
    throw err
  }
  const parsed = JSON.parse(text) as Partial<GatesFile>
  if (!Array.isArray(parsed.gates)) return null
  const gates = parsed.gates.map(normalizeGate).filter((g): g is Gate => g !== null)
  const maxSeen = gates.reduce((m, g) => Math.max(m, Number(g.id.slice(2)) || 0), 0)
  return { version: 1, nextId: Math.max(parsed.nextId ?? 1, maxSeen + 1), gates }
}

const questionKey = (q: string): string =>
  q
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "")

function replaceable(gates: readonly Gate[], input: RaiseGateInput): Gate {
  const id = input.replaces
  const old = gates.find((g) => g.id === id)
  if (!old) throw new Error(`GATE_NOT_FOUND: no gate ${id}`)
  if (old.status !== "open") throw new Error(`GATE_NOT_OPEN: ${id} is already ${old.status}`)
  if (old.taskId !== input.taskId) throw new Error(`GATE_NOT_REPLACEABLE: ${id} belongs to another task`)
  if (input.tabId && norm(input.tabId) !== norm(old.tabId))
    throw new Error(`GATE_NOT_REPLACEABLE: ${id} was raised from ${norm(old.tabId)}, not ${input.tabId}`)
  if (isHeld(old) || isHeld(input))
    throw new Error(`GATE_NOT_REPLACEABLE: ${id} is held for the owner to let through; withdraw it instead`)
  return old
}

function validateRaise(input: RaiseGateInput): { options: GateOption[]; question: string } {
  const question = input.question.trim()
  if (question.length === 0) throw new Error("question is required")
  if (question.length > GATE_QUESTION_MAX) throw new Error(`question is over ${GATE_QUESTION_MAX} characters`)
  if (input.context !== undefined && input.context.length > GATE_CONTEXT_MAX)
    throw new Error(`context is over ${GATE_CONTEXT_MAX} characters`)
  if (input.forward !== undefined && input.forward.length > GATE_FORWARD_MAX)
    throw new Error(`forward is over ${GATE_FORWARD_MAX} characters`)
  const options = [...(input.options ?? [])]
  if (options.length > GATE_OPTIONS_MAX) throw new Error(`at most ${GATE_OPTIONS_MAX} options`)
  const keys = new Set<string>()
  for (const option of options) {
    if (!OPTION_KEY.test(option.key)) throw new Error(`option key ${JSON.stringify(option.key)} must be a short word`)
    if (keys.has(option.key)) throw new Error(`duplicate option key ${option.key}`)
    if (option.label.trim().length === 0) throw new Error(`option ${option.key} needs a label`)
    keys.add(option.key)
  }
  if (input.recommended !== undefined && !keys.has(input.recommended))
    throw new Error(`recommended ${JSON.stringify(input.recommended)} is not one of the options`)
  return { options, question }
}

export class GatesStore {
  private gates: Gate[] = []
  private nextId = 1
  private loaded = false
  private readonly claimed = new Map<string, "initial" | "shown" | "quiet">()
  private readonly carried = new Map<string, number>()
  private onChange: () => void = () => {}

  constructor(
    private readonly path: string,
    private readonly now = () => new Date(),
  ) {}

  setOnChange(fn: () => void): void {
    this.onChange = fn
  }

  async init(): Promise<void> {
    await this.enqueue(async () => {
      const file = await readStore(this.path)
      if (!file) throw new Error(`gates store unreadable (${this.path}) — refusing to overwrite it`)
      this.gates = file.gates
      this.nextId = file.nextId
      this.loaded = true
      this.onChange()
    })
  }

  get(id: string): Gate | undefined {
    return this.gates.find((g) => g.id === id)
  }

  list(filter: GateFilter = {}): Gate[] {
    const status = filter.status ?? "open"
    return this.gates.filter(
      (g) => (filter.taskId === undefined || g.taskId === filter.taskId) && (status === "all" || g.status === status),
    )
  }

  active(): Gate[] {
    return this.gates.flatMap((g): Gate[] => {
      if (isClosed(g)) return []
      if (!this.onItsWay(g)) return [g]
      const again = this.claimed.get(g.id)
      if (!again || again === "initial") return []
      const { sending: _sending, ...shown } = g
      return [again === "quiet" ? shown : { ...shown, sending: true }]
    })
  }

  inboxItems(): AttentionInboxItem[] {
    return this.active().map((g) => {
      const detail: GateInboxDetail = {
        id: g.id,
        question: g.question,
        options: g.options,
        ...(g.recommended ? { recommended: g.recommended } : {}),
        ...(g.context ? { context: g.context } : {}),
        ...(g.status === "answered" ? { undelivered: true } : g.group ? { group: g.group } : {}),
        ...(g.wait ? { wait: g.wait } : {}),
        ...(g.sending ? { sending: true } : {}),
        ...(g.unsure ? { unsure: true } : {}),
        ...(gateIsHeld(g) ? { held: true } : {}),
      }
      return {
        taskId: g.taskId,
        tabId: g.tabId,
        state: "decision_needed",
        detail: { gate: detail },
        unread: !g.inboxRead,
        at: Date.parse(g.createdAt),
      }
    })
  }

  private onItsWay(gate: Gate): boolean {
    return isOwed(gate) && (gate.sending === true || this.claimed.has(gate.id))
  }

  async markInboxRead(id: string, at: number): Promise<boolean> {
    return this.mutate((gates) => {
      const gate = gates.find((g) => g.id === id)
      if (!gate || gate.inboxRead || isClosed(gate) || Date.parse(gate.createdAt) !== at) return { result: false }
      return { gates: gates.map((g) => (g === gate ? { ...g, inboxRead: true } : g)), result: true }
    })
  }

  async raise(input: RaiseGateInput): Promise<Gate> {
    const { options, question } = validateRaise(input)
    return await this.mutate((gates) => {
      const old = input.replaces === undefined ? undefined : replaceable(gates, input)
      const group = input.group ?? old?.group
      const deliveryId = input.deliveryId ?? old?.deliveryId
      const gate: Gate = {
        id: `g-${this.nextId}`,
        taskId: input.taskId,
        tabId: old ? old.tabId : (input.tabId ?? null),
        ...(deliveryId ? { deliveryId } : {}),
        question,
        options,
        ...(input.recommended ? { recommended: input.recommended } : {}),
        ...(input.context ? { context: input.context } : {}),
        ...(input.forward !== undefined ? { forward: input.forward } : {}),
        ...(input.press ? { press: input.press } : {}),
        ...(input.workflow ? { workflow: input.workflow } : {}),
        ...(group ? { group: group.slice(0, 200) } : {}),
        ...(input.header ? { header: input.header.slice(0, 60) } : {}),
        ...(input.look ? { look: input.look } : {}),
        ...(old ? { replaces: old.id } : {}),
        ...(input.approval ? { approval: true } : {}),
        status: "open",
        createdAt: old?.createdAt ?? this.now().toISOString(),
      }
      this.nextId += 1
      const kept = old ? gates.map((g): Gate => (g === old ? { ...g, status: "withdrawn" } : g)) : gates
      return { gates: [...kept, gate], result: gate }
    })
  }

  async answer(
    id: string,
    input: { option?: string; text?: string; look?: GateLook; by: GateAnswerSurface; claim?: boolean },
  ): Promise<Gate> {
    const text = input.text?.trim() || undefined
    if (input.option === undefined && text === undefined) throw new Error("answer needs an option or text")
    if (text !== undefined && text.length > GATE_ANSWER_TEXT_MAX)
      throw new Error(`text is over ${GATE_ANSWER_TEXT_MAX} characters`)
    return await this.mutate((gates) => {
      const gate = gates.find((g) => g.id === id)
      if (!gate) throw new Error(`GATE_NOT_FOUND: no gate ${id}`)
      if (gate.status !== "open") throw new Error(`GATE_NOT_OPEN: ${id} is already ${gate.status}`)
      if (isHeld(gate) && input.option === undefined)
        throw new Error(`BAD_OPTION: ${id} takes one of its options, not text`)
      if (input.option !== undefined && !gate.options.some((o) => o.key === input.option)) {
        const keys = gate.options.map((o) => o.key).join(", ")
        throw new Error(
          `BAD_OPTION: ${JSON.stringify(input.option)} is not an option of ${id}${keys ? ` (${keys})` : " (free text only)"}`,
        )
      }
      const next: Gate = {
        ...gate,
        status: "answered",
        handoff:
          gate.workflow || (isHeld(gate) && (gate.press || input.option !== GATE_FORWARD_SEND))
            ? "delivered"
            : "undelivered",
        answer: {
          ...(input.option !== undefined ? { option: input.option } : {}),
          ...(text !== undefined ? { text } : {}),
          ...(gate.look && input.look ? { look: input.look } : {}),
          by: input.by,
          at: this.now().toISOString(),
        },
      }
      if (input.claim && isOwed(next)) this.claimed.set(id, "initial")
      return { gates: gates.map((g) => (g === gate ? next : g)), result: next }
    })
  }

  async claimAgain(id: string, quiet = false): Promise<Gate> {
    return await this.mutate((gates) => {
      const gate = gates.find((g) => g.id === id)
      if (!gate) throw new Error(`GATE_NOT_FOUND: no gate ${id}`)
      if (!isOwed(gate) || (quiet && (!gateWaitRetries(gate.wait) || gate.unsure)))
        throw new Error(`GATE_NOT_OPEN: ${id} has no answer waiting to be sent`)
      if (this.onItsWay(gate) || this.now().getTime() < (this.carried.get(id) ?? 0))
        throw new Error(`GATE_NOT_OPEN: the answer to ${id} is already being sent`)
      this.claimed.set(id, quiet ? "quiet" : "shown")
      if (quiet) return { result: gate }
      const next = settledAs(gate, "undelivered")
      return { gates: gates.map((g) => (g === gate ? next : g)), result: next }
    })
  }

  async startSending(gate: Gate): Promise<Gate[]> {
    return await this.mutate((gates) => {
      const others = this.undeliveredFor(gate.taskId, gate.tabId).filter(
        (g) => this.now().getTime() >= (this.carried.get(g.id) ?? 0),
      )
      for (const g of others) this.claimed.set(g.id, "quiet")
      const batch = [...others, gate]
      const ids = new Set(batch.map((g) => g.id))
      return {
        gates: gates.map((g): Gate => (ids.has(g.id) && isOwed(g) ? { ...g, sending: true } : g)),
        result: batch,
      }
    })
  }

  async endSending(ids: readonly string[], end: GateSendEnd, wait?: GateWait): Promise<void> {
    try {
      await this.mutate((gates) => {
        for (const id of ids) this.claimed.delete(id)
        return {
          gates: gates.map((g): Gate => (ids.includes(g.id) && isOwed(g) ? settledAs(g, end, wait) : g)),
          result: undefined,
        }
      })
    } finally {
      for (const id of ids) this.claimed.delete(id)
    }
  }

  async attachDelivery(id: string, deliveryId: string): Promise<Gate> {
    return await this.mutate((gates) => {
      const gate = gates.find((g) => g.id === id)
      if (!gate) throw new Error(`GATE_NOT_FOUND: no gate ${id}`)
      const next: Gate = { ...gate, deliveryId }
      return { gates: gates.map((g) => (g === gate ? next : g)), result: next }
    })
  }

  async withdraw(id: string): Promise<Gate> {
    return await this.mutate((gates) => {
      const gate = gates.find((g) => g.id === id)
      if (!gate) throw new Error(`GATE_NOT_FOUND: no gate ${id}`)
      if (this.onItsWay(gate)) throw new Error(`GATE_NOT_OPEN: the answer to ${id} is already being sent`)
      if (!isWithdrawable(gate))
        throw new Error(`GATE_NOT_OPEN: ${id} is already ${gate.status === "answered" ? "delivered" : gate.status}`)
      const next: Gate = { ...gate, status: "withdrawn" }
      return { gates: gates.map((g) => (g === gate ? next : g)), result: next }
    })
  }

  async skip(ids: readonly string[]): Promise<Gate[]> {
    return await this.mutate((gates) => {
      for (const id of ids) {
        const gate = gates.find((g) => g.id === id)
        if (!gate) throw new Error(`GATE_NOT_FOUND: no gate ${id}`)
        if (gate.status !== "open") throw new Error(`GATE_NOT_OPEN: ${id} is already ${gate.status}`)
        if (gateIsHeld(gate)) throw new Error(`GATE_NOT_SKIPPABLE: ${id} takes one of its options`)
      }
      const skipped = this.now().toISOString()
      const next = gates.map(
        (g): Gate =>
          ids.includes(g.id)
            ? { ...g, status: "withdrawn", skipped, handoff: g.workflow ? "delivered" : "undelivered" }
            : g,
      )
      return { gates: next, result: next.filter((g) => ids.includes(g.id)) }
    })
  }

  async unskip(ids: readonly string[]): Promise<Gate[]> {
    return await this.mutate((gates) => {
      for (const id of ids) {
        const gate = gates.find((g) => g.id === id)
        if (!gate) throw new Error(`GATE_NOT_FOUND: no gate ${id}`)
        const told = gate.workflow
          ? this.now().getTime() >= Date.parse(gate.skipped ?? "") + GATE_UNDO_MS
          : !isOwed(gate) || this.onItsWay(gate) || this.now().getTime() < (this.carried.get(id) ?? 0)
        if (!gate.skipped || told) throw new Error(`GATE_NOT_OPEN: the session was already told that ${id} was skipped`)
      }
      const next = gates.map((g): Gate => {
        if (!ids.includes(g.id)) return g
        const { skipped: _skipped, handoff: _handoff, ...open } = g
        return { ...open, status: "open" }
      })
      return { gates: next, result: next.filter((g) => ids.includes(g.id)) }
    })
  }

  waitingToSend(): Gate[] {
    return this.gates.filter(
      (g) => g.status === "answered" && isOwed(g) && !g.unsure && gateWaitRetries(g.wait) && !this.onItsWay(g),
    )
  }

  toldLater(): Gate[] {
    return this.gates.filter((g) => g.skipped !== undefined && isOwed(g) && !g.unsure)
  }

  async withdrawTask(taskId: string): Promise<void> {
    await this.mutate((gates) => {
      const hit = (g: Gate) => g.taskId === taskId && isWithdrawable(g)
      if (!gates.some(hit)) return { result: undefined }
      return { gates: gates.map((g): Gate => (hit(g) ? { ...g, status: "withdrawn" } : g)), result: undefined }
    })
  }

  sameQuestionOpen(gate: Gate): Gate[] {
    const mine = questionKey(gate.question)
    return this.list({ taskId: gate.taskId }).filter((g) => {
      if (g.id === gate.id || isHeld(g)) return false
      const theirs = questionKey(g.question)
      const [short, long] = mine.length <= theirs.length ? [mine, theirs] : [theirs, mine]
      return short.length >= 6 && long.startsWith(short)
    })
  }

  undeliveredFor(taskId: string, tabId: string | null | undefined): Gate[] {
    return this.gates.filter(
      (g) => g.taskId === taskId && isOwed(g) && !g.unsure && !this.onItsWay(g) && norm(g.tabId) === norm(tabId),
    )
  }

  carryWithSend(ids: readonly string[]): void {
    const until = this.now().getTime() + CARRY_MS
    for (const id of ids) this.carried.set(id, until)
  }

  async markDelivered(ids: readonly string[]): Promise<void> {
    await this.mutate((gates) => {
      for (const id of ids) this.carried.delete(id)
      const hit = (g: Gate) => ids.includes(g.id) && isOwed(g)
      if (!gates.some(hit)) return { result: undefined }
      return {
        gates: gates.map((g): Gate => (hit(g) ? settledAs(g, "delivered") : g)),
        result: undefined,
      }
    })
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    return serialized(this.path, operation)
  }

  private async mutate<T>(fn: (gates: readonly Gate[]) => { gates?: Gate[]; result: T }): Promise<T> {
    const outcome = await this.enqueue(async () => {
      if (!this.loaded) throw new Error(`gates store never loaded (${this.path}) — refusing to overwrite it`)
      const { gates, result } = fn(this.gates)
      if (!gates) return { result, changed: false }
      const closed = gates.filter(isClosed)
      const dropped = new Set(closed.slice(0, Math.max(0, closed.length - MAX_CLOSED_GATES)))
      const kept = gates.filter((g) => !dropped.has(g))
      const body: GatesFile = { version: 1, nextId: this.nextId, gates: kept }
      await writeJsonAtomic(this.path, body)
      this.gates = kept
      return { result, changed: true }
    })
    if (outcome.changed) this.onChange()
    return outcome.result
  }
}
