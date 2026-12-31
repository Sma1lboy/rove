import { randomUUID } from "node:crypto"
import { answerHeadless, headlessQuestion } from "@sma1lboy/rove-core/engine/headless/answer.ts"
import { headlessLivePath, readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { answerOnScreen, questionError, readQuestion } from "@sma1lboy/rove-core/engine/screen/answer-question.ts"
import { listHostedSessions, openHostedSessionHost } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { enginePresence } from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { hostedKeyFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { ptyScopeOf } from "../../tabs/pty-scope.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "../../verbs/types.ts"
import { daemonOf, taskToActOn } from "../handler-helpers.ts"
import { noteTarget, targetTab } from "./handlers-queue.ts"

function answerOf({ args }: VerbContext) {
  const id = args.str("id")
  const text = args.raw("text")
  const options = [
    ...new Set(
      args
        .str("option")
        ?.split(",")
        .map((key) => key.trim()) ?? [],
    ),
  ]
  if (id === undefined && text === undefined && options.length === 0) return null
  if (id === undefined || (text === undefined && options.length === 0))
    throw new ApiError(
      "pass --id with --option N or --text TEXT; without any of them the open question is shown",
      "MISSING_FLAG",
      helpStep("question-answer"),
    )
  return { id, options, ...(text === undefined ? {} : { text }) }
}

async function questionAnswer(ctx: VerbContext): Promise<unknown> {
  const answer = answerOf(ctx)
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const task = await taskToActOn(daemon, taskId)
  const tabId = ctx.args.str("tab") ?? task.ptyAlias?.tabId ?? targetTab(task, undefined) ?? "tab-1"
  const where = { ok: true, taskId, tabId }
  const live = readHeadlessLive(headlessLivePath(taskId, tabId))
  if (live) {
    if (!answer) return { ...where, open: headlessQuestion(live) }
    const once = ctx.once ?? randomUUID()
    return { ...where, answered: true, ...(await answerHeadless(taskId, tabId, live, answer, once)) }
  }
  const key = hostedKeyFor(taskId, tabId, await ptyScopeOf(daemon, task))
  if (key === null) throw new ApiError(`tab ${tabId} belongs to a child task's conversation`, "TAB_NOT_FOUND")
  const host = await openHostedSessionHost()
  if (!host) throw questionError.none()
  try {
    const session = (await listHostedSessions(host.rpc)).find((row) => row.key === key && row.alive)
    const presence = await enginePresence(session?.pid, taskEngineArgv(task))
    if (presence.kind !== "engine") throw presence.kind === "none" ? questionError.none() : questionError.other()
    const vendor = presence.vendor ?? (noteTarget(task, tabId).engine as VendorId | undefined)
    if (!answer) return { ...where, open: await readQuestion(host.rpc, key, vendor) }
    return { ...where, answered: true, ...(await answerOnScreen(host.rpc, key, vendor, answer)) }
  } finally {
    host.close()
  }
}

export const QUESTION_ANSWER_VERB: VerbSpec = {
  name: "question-answer",
  brief: "Show or answer the question card an engine has open in a session.",
  group: "drive",
  summary:
    "Show or answer the question card (the engine's own question with options) open in a session. Without --id it returns { open: { id, question, options, several? } }; with --id and --option or --text it answers that question once and returns { answered: true, next? }, `next` being the card's next question or its last step, which sends the answers. Only the user's own decision goes in here. Permission prompts, trust questions, sign-ins and everything else an engine asks are refused (NOT_A_QUESTION).",
  flags: [
    F.taskId(true),
    {
      name: "tab",
      type: "string",
      placeholder: "tab-N",
      description: "The session's tab. Default: its canonical engine tab.",
    },
    { name: "id", type: "string", placeholder: "ID", description: "The `open.id` this answer is for." },
    {
      name: "option",
      type: "string",
      placeholder: "N",
      description: "The option's key from `open.options`; several, like 1,3, where the question says `several`.",
    },
    {
      name: "text",
      type: "string",
      placeholder: "TEXT",
      description: "An answer in the user's own words; line breaks are kept.",
    },
  ],
  handler: questionAnswer,
}
