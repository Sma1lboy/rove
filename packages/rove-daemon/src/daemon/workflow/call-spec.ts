import { GATE_OPTIONS_MAX, type GateOption } from "../contracts/gate-contracts.ts"
import type {
  WorkflowAgent,
  WorkflowLimits,
  WorkflowQuestion,
  WorkflowShape,
  WorkflowTree,
} from "../contracts/workflow-contracts.ts"
import { checkShape } from "./result-shape.ts"

const ENGINE_FIELDS = ["engine", "model", "effort", "profile", "machine"] as const
const WORK_FIELDS = ["tree", "mode", "prompt", "input", "schema"] as const
const WORD = /^[^\s-]\S*$/
const ENGINE_ID = /^[A-Za-z0-9][\w.-]*$/
const COMMIT = /^[0-9a-f]{7,64}$/i

function fieldsOf(value: unknown, what: string, known: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`${what} must be an object`)
  const stray = Object.keys(value).find((key) => !known.includes(key))
  if (stray) throw new TypeError(`${what} has no field ${JSON.stringify(stray)}; it takes ${known.join(", ")}`)
  return value as Record<string, unknown>
}

function readTree(tree: unknown): WorkflowTree | undefined {
  if (tree === undefined) return undefined
  if (typeof tree === "string" && tree.trim() && tree.length <= 100) return tree
  const at = (tree as { at?: unknown } | null)?.at
  if (typeof at === "string" && COMMIT.test(at)) return { at }
  throw new TypeError("agent tree must be a name, or { at: <commit> } such as { at: draft.head }")
}

export function plainJson(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value) ?? "null")
}

export function readAgent(engine: unknown, work: unknown): WorkflowAgent {
  const config = fieldsOf(engine, "agent config", ENGINE_FIELDS)
  const task = fieldsOf(work, "agent task", WORK_FIELDS)
  if (typeof config.engine !== "string" || !ENGINE_ID.test(config.engine))
    throw new TypeError("agent engine must be an engine id from `rove api engine-list`, not a command line")
  const picked: Record<string, string> = {}
  for (const key of ENGINE_FIELDS.slice(1)) {
    const value = config[key]
    if (value === undefined) continue
    if (typeof value !== "string" || !WORD.test(value)) throw new TypeError(`agent ${key} must be one word`)
    picked[key] = value
  }
  const mode = task.mode ?? "read"
  if (mode !== "read" && mode !== "write") throw new TypeError('agent mode must be "read" or "write"')
  if (typeof task.prompt !== "string" || !task.prompt.trim()) throw new TypeError("agent prompt is required")
  if (task.schema !== undefined) checkShape(task.schema)
  const tree = readTree(task.tree)
  const input = plainJson(task.input)
  return {
    engine: config.engine,
    ...picked,
    ...(tree === undefined ? {} : { tree }),
    mode,
    prompt: task.prompt.trim(),
    ...(input === undefined ? {} : { input }),
    ...(task.schema === undefined ? {} : { schema: task.schema as WorkflowShape }),
  }
}

export function recheckAgent(value: unknown): WorkflowAgent {
  const all = fieldsOf(value, "agent", [...ENGINE_FIELDS, ...WORK_FIELDS])
  const pick = (keys: readonly string[]) =>
    Object.fromEntries(keys.flatMap((key) => (all[key] === undefined ? [] : [[key, all[key]]])))
  return readAgent(pick(ENGINE_FIELDS), pick(WORK_FIELDS))
}

export function readQuestion(question: unknown, options: unknown = []): WorkflowQuestion {
  if (typeof question !== "string" || !question.trim()) throw new TypeError("ask needs a question")
  if (!Array.isArray(options) || options.length > GATE_OPTIONS_MAX)
    throw new TypeError(`ask takes a list of at most ${GATE_OPTIONS_MAX} options`)
  const answersWithLabel = options.every((option) => typeof option === "string")
  const rows = options.map((option: unknown, i): GateOption => {
    if (answersWithLabel) return { key: `o${i + 1}`, label: option as string }
    const row = option as Partial<GateOption> | null
    if (typeof row?.key !== "string" || typeof row.label !== "string")
      throw new TypeError("ask options are all strings, or all { key, label, detail? }")
    return { key: row.key, label: row.label, ...(typeof row.detail === "string" ? { detail: row.detail } : {}) }
  })
  return { question, options: rows, answersWithLabel }
}

export function recheckQuestion(value: unknown): WorkflowQuestion {
  const { question, options, answersWithLabel } = fieldsOf(value, "ask", ["question", "options", "answersWithLabel"])
  if (typeof answersWithLabel !== "boolean") throw new TypeError("ask must say how it is answered")
  return { ...readQuestion(question, options), answersWithLabel }
}

export function tighten(limits: WorkflowLimits, asked: unknown): WorkflowLimits {
  const wanted = fieldsOf(asked, "budget", ["parallel", "agents"])
  const lower = (key: "parallel" | "agents"): number => {
    const value = wanted[key]
    if (value === undefined) return limits[key]
    if (!Number.isInteger(value) || (value as number) < 1)
      throw new TypeError(`budget ${key} must be a positive integer`)
    return Math.min(limits[key], value as number)
  }
  return { parallel: lower("parallel"), agents: lower("agents") }
}
