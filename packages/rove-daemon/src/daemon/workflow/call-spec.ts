import { GATE_OPTIONS_MAX, type GateOption } from "../contracts/gate-contracts.ts"
import type {
  WorkflowAgent,
  WorkflowLimits,
  WorkflowMeta,
  WorkflowQuestion,
  WorkflowShape,
  WorkflowTree,
} from "../contracts/workflow-contracts.ts"
import { checkJsonSchema, hasJsonType, isObject, looksLikeJsonSchema } from "./json-schema.ts"
import { checkShape } from "./result-shape.ts"

const ENGINE_FIELDS = ["engine", "model", "effort", "profile", "machine"] as const
const WORK_FIELDS = ["tree", "mode", "prompt", "input", "schema"] as const
const OPTION_FIELDS = [...ENGINE_FIELDS, "tree", "mode", "input", "schema", "label", "phase", "isolation"] as const
const LABEL_MAX = 80
const TITLE_MAX = 500
const PHASES_MAX = 50
const WORD = /^[^\s-]\S*$/
const ENGINE_ID = /^[A-Za-z0-9][\w.-]*$/
const COMMIT = /^[0-9a-f]{7,64}$/i

export const isEngineId = (value: unknown): value is string => typeof value === "string" && ENGINE_ID.test(value)

type Fields = Readonly<Record<string, unknown>>

export interface StepNames {
  readonly label?: string
  readonly phase?: string
}

function pick(from: Fields, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(keys.flatMap((key) => (from[key] === undefined ? [] : [[key, from[key] as string]])))
}

export function fieldsOf(value: unknown, what: string, known?: readonly string[]): Fields {
  if (!isObject(value)) throw new TypeError(`${what} must be an object`)
  const stray = known && Object.keys(value).find((key) => !known.includes(key))
  if (known && stray) throw new TypeError(`${what} has no field ${JSON.stringify(stray)}; it takes ${known.join(", ")}`)
  return value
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

function readSchema(schema: unknown, direct: boolean): Pick<WorkflowAgent, "schema" | "jsonSchema"> {
  if (schema === undefined) return {}
  let wrong: unknown
  try {
    checkShape(schema)
    if (!direct || !looksLikeJsonSchema(schema)) return { schema: schema as WorkflowShape }
  } catch (err) {
    wrong = err
  }
  if (looksLikeJsonSchema(schema) || hasJsonType(schema)) return { jsonSchema: checkJsonSchema(plainJson(schema)) }
  throw wrong
}

function readConfig(config: Fields, direct: boolean): Pick<WorkflowAgent, (typeof ENGINE_FIELDS)[number]> {
  if (!(direct && config.engine === undefined) && !isEngineId(config.engine))
    throw new TypeError("agent engine must be an engine id from `rove api engine-list`, not a command line")
  for (const key of ENGINE_FIELDS.slice(1)) {
    const value = config[key]
    if (value !== undefined && (typeof value !== "string" || !WORD.test(value)))
      throw new TypeError(`agent ${key} must be one word`)
  }
  return pick(config, ENGINE_FIELDS)
}

function readTask(task: Fields): Pick<WorkflowAgent, "tree" | "mode" | "prompt" | "input"> {
  const mode = task.mode ?? "read"
  if (mode !== "read" && mode !== "write") throw new TypeError('agent mode must be "read" or "write"')
  if (typeof task.prompt !== "string" || !task.prompt.trim()) throw new TypeError("agent prompt is required")
  return { tree: readTree(task.tree), mode, prompt: task.prompt.trim(), input: plainJson(task.input) }
}

export function readAgent(engine: unknown, work: unknown): WorkflowAgent {
  const config = readConfig(fieldsOf(engine, "agent config", ENGINE_FIELDS), false)
  const task = fieldsOf(work, "agent task", WORK_FIELDS)
  return { ...config, ...readTask(task), ...readSchema(task.schema, false) }
}

function readName(value: unknown, what: string, most: number): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`${what} must be a text`)
  return value.trim().slice(0, most)
}

export function readDirectAgent(prompt: unknown, options: unknown = {}): { readonly agent: WorkflowAgent } & StepNames {
  const all = fieldsOf(options, "agent options", OPTION_FIELDS)
  const { isolation, tree } = all
  if (isolation !== undefined && isolation !== "worktree") throw new TypeError('agent isolation can only be "worktree"')
  if (isolation !== undefined && tree !== undefined)
    throw new TypeError("agent takes isolation or tree, not both: isolation is a new worktree, tree names a shared one")
  const mode = all.mode ?? (isolation === undefined ? "read" : "write")
  return {
    label: readName(all.label, "agent label", LABEL_MAX),
    phase: readName(all.phase, "agent phase", TITLE_MAX),
    agent: {
      ...readConfig(all, true),
      ...readTask({ ...all, prompt, mode }),
      ...readSchema(all.schema, true),
      direct: true,
    },
  }
}

export function recheckAgent(value: unknown): WorkflowAgent {
  const all = fieldsOf(value, "agent", [...ENGINE_FIELDS, ...WORK_FIELDS, "jsonSchema", "direct"])
  if (all.direct !== undefined && all.direct !== true) throw new TypeError("agent direct is not valid")
  if (all.schema !== undefined) checkShape(all.schema)
  return {
    ...readConfig(all, all.direct === true),
    ...readTask(all),
    schema: all.schema as WorkflowShape | undefined,
    jsonSchema: all.jsonSchema === undefined ? undefined : checkJsonSchema(all.jsonSchema),
    direct: all.direct === true || undefined,
  }
}

function readTitle(value: unknown, what: string, most: number): string {
  const title = readName(value, what, most)
  if (title === undefined) throw new TypeError(`${what} is missing`)
  return title
}

export function readMeta(value: unknown): WorkflowMeta {
  const { name, description, phases } = fieldsOf(plainJson(value), "meta")
  if (phases !== undefined && (!Array.isArray(phases) || phases.length > PHASES_MAX))
    throw new TypeError(`meta phases must be a list of at most ${PHASES_MAX} titles`)
  return {
    name: readTitle(name, "meta name", LABEL_MAX),
    description: readName(description, "meta description", TITLE_MAX),
    phases: (phases as readonly unknown[] | undefined)?.map((entry) => {
      const { title, detail } =
        typeof entry === "string" ? { title: entry, detail: undefined } : fieldsOf(entry, "each meta phase")
      return {
        title: readTitle(title, "meta phase title", TITLE_MAX),
        detail: readName(detail, "meta phase detail", TITLE_MAX),
      }
    }),
  }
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
