import {
  ASK_DEFERRED,
  ASK_DISMISSED,
  ASK_IN_WORDS,
  ASK_REPLIED,
  ASK_SAID,
  type HeadlessHost,
  askSteps,
} from "../../headless/live.ts"
import type { AcpSessionUpdate } from "./protocol.ts"

export interface Question {
  readonly question: string
  readonly options: readonly string[]
}

export interface Asked {
  readonly id: string
  readonly questions: readonly Question[]
}

const optionLabel = (option: unknown): string =>
  typeof option === "string" ? option : String((option as { label?: unknown } | null)?.label ?? "")

export function askedIn(update: AcpSessionUpdate): Asked | null {
  const input = (update.rawInput ?? update.args) as { questions?: unknown } | undefined
  const list = Array.isArray(input?.questions) ? (input.questions as { question?: unknown; options?: unknown }[]) : []
  const questions = list.map((one) => ({
    question: String(one?.question ?? "").trim(),
    options: (Array.isArray(one?.options) ? one.options : []).map(optionLabel).filter((label) => label.trim()),
  }))
  const drawn = questions.length > 0 && questions.every(({ question, options }) => question && options.length > 0)
  return drawn ? { id: String(update.toolCallId ?? ""), questions } : null
}

export async function answerAsked(
  host: Pick<HeadlessHost, "ask" | "keep">,
  { id, questions }: Asked,
  nextMessage: () => string | undefined,
): Promise<string> {
  const keys = await askSteps(
    host,
    id,
    questions.map(({ question, options }) => ({
      title: question,
      options: options.map((label, n) => ({ key: String(n), label })),
    })),
    (key) => !/^\d+$/.test(key),
  )
  const given = questions.flatMap(({ question, options }, i) => {
    const label = options[Number(keys[i])]
    return label === undefined ? [] : [{ question, label }]
  })
  const left = keys.includes(ASK_SAID) ? ASK_IN_WORDS : keys.includes(ASK_REPLIED) ? ASK_DEFERRED : null
  if (left) {
    const already = given.map(({ question, label }) => `- ${question} → ${label}`)
    return [[left, ...(already.length ? ["Already answered:", ...already] : [])].join("\n"), nextMessage()]
      .filter(Boolean)
      .join("\n\n")
  }
  if (given.length < questions.length) return ASK_DISMISSED
  const [only] = given
  if (given.length === 1 && only) return only.label
  return given.map(({ question, label }) => `${JSON.stringify(question)}=${JSON.stringify(label)}`).join("\n")
}
