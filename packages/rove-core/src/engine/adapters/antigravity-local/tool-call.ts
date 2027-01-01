import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { messageTag } from "../../../cards/react.ts"
import { ASK_DEFERRED, ASK_DISMISSED, ASK_IN_WORDS } from "../../headless/live.ts"

export interface AntigravityCall {
  readonly name: string
  readonly input: Record<string, unknown>
}

type Args = Record<string, unknown>

export function decodeAntigravityArgs(args: Args): Args {
  return Object.fromEntries(
    Object.entries(args).map(([key, value]) => {
      if (typeof value !== "string") return [key, value]
      try {
        return [key, JSON.parse(value) as unknown]
      } catch {
        return [key, value]
      }
    }),
  )
}

const known = (fields: Args): Args => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))

const joined = (edits: readonly unknown[], key: string): string =>
  edits.map((edit) => (isObject(edit) ? String(edit[key] ?? "") : "")).join("\n…\n")

const words = (...parts: unknown[]): string | undefined =>
  parts.filter((part) => typeof part === "string" && part).join(" ") || undefined

const TOOLS: Record<string, (args: Args) => readonly [name: string, input: Args]> = {
  run_command: (a) => ["Bash", { command: a.CommandLine }],
  read_file: (a) => [
    "Read",
    {
      file_path: a.Path,
      offset: a.StartLine,
      limit: typeof a.StartLine === "number" && typeof a.EndLine === "number" ? a.EndLine - a.StartLine + 1 : undefined,
    },
  ],
  edit_file: (a) => [
    "Edit",
    {
      file_path: a.Path,
      old_string: Array.isArray(a.Edits) ? joined(a.Edits, "Target") : a.Target,
      new_string: Array.isArray(a.Edits) ? joined(a.Edits, "Replacement") : a.Replacement,
    },
  ],
  write_file: (a) => ["Write", { file_path: a.Path, content: a.Content }],
  search_web: (a) => ["WebSearch", { query: a.query }],
  update_steps: (a) => {
    const todos = (Array.isArray(a.steps) ? a.steps : []).filter(isObject).map((step) => ({
      content: step.title,
      status: String(step.status).toLowerCase(),
    }))
    const now = todos.find((todo) => todo.status === "in_progress") ?? todos.at(-1)
    return ["TodoWrite", { todos, description: now?.content }]
  },
  invoke_subagent: (a) => ["Agent", { description: a.Role, prompt: a.Prompt }],
  define_subagent: (a) => ["define_subagent", { description: words(a.Name, a.Description), prompt: a.SystemPrompt }],
  manage_subagents: (a) => ["manage_subagents", { description: a.Action }],
  manage_task: (a) => ["manage_task", { description: words(a.Action, a.TaskId), input: a.Input }],
  schedule: (a) => ["schedule", { ...a, prompt: a.Prompt, Prompt: undefined }],
  generate_image: (a) => ["generate_image", { description: a.ImageName, prompt: a.Prompt, images: a.ImagePaths }],
  send_message: (a) => ["send_message", { description: a.Message, recipient: a.Recipient }],
  post_message: (a) => ["post_message", { description: a.text }],
  swarm: (a) => ["swarm", { description: words(a.action, a.name, a.title), prompt: a.brief }],
  run_workflow: (a) => ["run_workflow", { description: a.Description, script: a.Script }],
  finish: (a) => ["finish", { description: a.result }],
}

export function antigravityCall(tool: string, args: unknown): AntigravityCall {
  const given = isObject(args) ? (args as Args) : {}
  const mapped = TOOLS[tool]?.(given)
  if (!mapped) return { name: tool, input: given }
  const [name, input] = mapped
  return { name, input: known({ description: given.toolSummary, ...input }) }
}

const LEFT = [ASK_IN_WORDS, ASK_DEFERRED, ASK_DISMISSED]

function givenAnswer(body: string, count: number): string | null {
  const marks = Array.from({ length: count }, (_, i) => `${i ? "\n" : ""}A${i + 1}: `)
  const size = (body.length - marks.join("").length) / count
  const answer = body.slice(4, 4 + size)
  return marks.map((mark) => mark + answer).join("") === body ? answer : null
}

export interface AskResult {
  readonly output: string
  readonly message?: string
}

export function antigravityAnswers(questions: unknown, output: string): AskResult {
  const at = Array.isArray(questions) ? output.search(/^A1: /m) : -1
  if (!Array.isArray(questions) || at < 0) return { output }
  const head = output.slice(0, at)
  const asked = questions.map((one) => String((one as { question?: unknown } | null)?.question ?? ""))
  const answer = givenAnswer(output.slice(at), asked.length)
  if (answer !== null) {
    if (messageTag(answer)) return { output: head + ASK_IN_WORDS, message: answer }
    if (LEFT.some((left) => answer.startsWith(left))) {
      const [left = "", ...rest] = answer.split("\n\n")
      return { output: head + left, ...(rest.length > 0 ? { message: rest.join("\n\n") } : {}) }
    }
    if (asked.length > 1 && answer.startsWith(`${JSON.stringify(asked[0])}=`)) return { output: head + answer }
  }
  const lines = output.slice(at).replace(/^A(\d+): (.*)$/gm, (line, n: string, label: string) => {
    const question = asked[Number(n) - 1]
    return question ? `${JSON.stringify(question)}=${JSON.stringify(label)}` : line
  })
  return { output: head + lines }
}
