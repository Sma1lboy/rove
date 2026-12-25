import {
  WORKFLOW_ITEMS_MAX,
  type WorkerMessage,
  type WorkflowCall,
  type WorkflowLimits,
} from "../contracts/workflow-contracts.ts"
import { recheckAgent, recheckQuestion } from "./call-spec.ts"

const STEP_KEY = /^\d[\d.[\]]*$/
const CLOCK_KEY = /^\d[\d.[\]]*@\d+$/
const PRINT = /^[0-9a-f]{32}$/

type Fields = Readonly<Record<string, unknown>>

function fields(value: unknown, what: string): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`${what} is not an object`)
  return value as Fields
}

function text(value: unknown, what: string, form?: RegExp): string {
  if (typeof value !== "string" || (form && !form.test(value))) throw new TypeError(`${what} is not valid`)
  return value
}

function whole(value: unknown, what: string, least: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < least) throw new TypeError(`${what} is not valid`)
  return value as number
}

function readCall(value: unknown): WorkflowCall {
  const call = fields(value, "call")
  if (call.kind === "agent") return { kind: "agent", agent: recheckAgent(call.agent) }
  if (call.kind === "ask") return { kind: "ask", ask: recheckQuestion(call.ask) }
  if (call.kind !== "group") throw new TypeError("call kind is not valid")
  const count = whole(call.count, "group count", 0)
  if (count > WORKFLOW_ITEMS_MAX) throw new RangeError(`a group has at most ${WORKFLOW_ITEMS_MAX} entries`)
  return { kind: "group", count }
}

function readLimits(value: unknown): WorkflowLimits {
  const { parallel, agents } = fields(value, "limits")
  return { parallel: whole(parallel, "parallel limit", 1), agents: whole(agents, "agents limit", 1) }
}

export function readWorkerMessage(raw: unknown): WorkerMessage {
  const message = fields(raw, "message")
  switch (message.t) {
    case "ready":
      return { t: "ready" }
    case "step":
      return {
        t: "step",
        key: text(message.key, "step key", STEP_KEY),
        print: text(message.print, "step print", PRINT),
        call: readCall(message.call),
        ...(message.over === true ? { over: true } : {}),
        ...(message.phase === undefined ? {} : { phase: text(message.phase, "step phase") }),
      }
    case "budget":
      return { t: "budget", limits: readLimits(message.limits) }
    case "phase":
      return { t: "phase", title: text(message.title, "phase title") }
    case "log":
      return { t: "log", text: text(message.text, "log text") }
    case "clock": {
      if (typeof message.value !== "number" || !Number.isFinite(message.value))
        throw new TypeError("clock value is not valid")
      return { t: "clock", key: text(message.key, "clock key", CLOCK_KEY), value: message.value }
    }
    case "unclock":
      if (!Array.isArray(message.keys)) throw new TypeError("clock keys are not valid")
      return { t: "unclock", keys: message.keys.map((key) => text(key, "clock key", CLOCK_KEY)) }
    case "done":
      return { t: "done", result: message.result ?? null }
    case "failed":
      return { t: "failed", error: text(message.error, "error") }
    default:
      throw new TypeError("message type is not known")
  }
}
