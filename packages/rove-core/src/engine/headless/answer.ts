import { type OpenQuestion, type QuestionAnswer, questionError } from "../screen/answer-question.ts"
import { handOver } from "./hand-over.ts"
import {
  type HeadlessAsk,
  type HeadlessLive,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "./live.ts"
import { openQuestion } from "./question.ts"

const LOOK_MS = 25
const LIMIT_MS = 10_000

const described = (ask: HeadlessAsk): OpenQuestion => ({
  id: ask.id,
  question: ask.title,
  options: ask.options.map(({ label, detail }, i) => ({ key: String(i + 1), label, ...(detail ? { detail } : {}) })),
})

export function headlessQuestion(live: HeadlessLive): OpenQuestion {
  if (!live.ask) throw questionError.none()
  if (!live.ask.question) throw questionError.other()
  return described(live.ask)
}

export async function answerHeadless(
  taskId: string,
  tabId: string,
  live: HeadlessLive,
  answer: QuestionAnswer,
  once: string,
): Promise<{ readonly next?: OpenQuestion }> {
  headlessQuestion(live)
  if (openQuestion(live.ask) !== answer.id) throw questionError.changed()
  if (answer.options.length + (answer.text === undefined ? 0 : 1) !== 1)
    throw questionError.option("this question takes one answer: one --option, or --text")
  if (answer.text !== undefined) {
    const text = answer.text.trim()
    if (!text) throw questionError.option("--text is empty")
    const outcome = live.took ? await handOver(taskId, tabId, { id: once, text, own: true, ask: answer.id }) : "refused"
    if (outcome === "refused") throw questionError.changed()
    if (outcome === "unknown") throw questionError.unsure()
  } else {
    const option = live.ask?.options.find((_, i) => String(i + 1) === answer.options[0])
    if (!option) throw questionError.option(`--option ${answer.options[0]} is not one of the card's options`)
    sendHeadlessControl(headlessControlPath(taskId, tabId), { op: "answer", id: answer.id, key: option.key })
  }
  const until = Date.now() + LIMIT_MS
  while (Date.now() < until) {
    const now = readHeadlessLive(headlessLivePath(taskId, tabId))
    if (now?.ask?.id !== answer.id) return now?.ask?.question ? { next: described(now.ask) } : {}
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
  }
  throw questionError.unsure()
}
