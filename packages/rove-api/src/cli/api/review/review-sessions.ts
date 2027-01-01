import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { resolveCommandProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { withEngineHostedArgs, withEngineModel } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { whichNow } from "@sma1lboy/rove-core/lib/node/process/which.ts"
import { quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import {
  type ReviewSession,
  mergeReviews,
  parseDecisions,
  parseReview,
} from "@sma1lboy/rove-core/verify/review-result.ts"
import {
  type ReviewTrack,
  projectPriorities,
  reviewTracks,
  reviewerPolicy,
} from "@sma1lboy/rove-core/verify/reviewer-policy.ts"
import { VERIFY_OUTPUT_SCHEMA } from "@sma1lboy/rove-core/verify/rubric.ts"
import type { VerifierRunInput, VerifierRunResult } from "@sma1lboy/rove-core/verify/runner.ts"
import type { VerifyModelOutput, VerifyRiskLevel } from "@sma1lboy/rove-core/verify/types.ts"
import type { ReadOutputEnvelope } from "../tabs/read-output-page.ts"
import { ApiError } from "../verbs/types.ts"

export function assistantReply(messages: readonly Message[], token: string) {
  for (const msg of messages.slice().reverse()) {
    if (msg.role !== "assistant") continue
    for (const block of msg.blocks) {
      if (block.type !== "text") continue
      const start = block.text.indexOf(token)
      if (start < 0) continue
      const body = block.text
        .slice(start + token.length)
        .trim()
        .replace(/^\x60{3}(?:json)?\s*/, "")
        .replace(/\x60{3}$/, "")
        .trim()
      if (!body.endsWith("}")) continue
      return { raw: JSON.parse(body) as unknown, usage: msg.usage }
    }
  }
}

interface Context {
  client: DaemonRpc
  parent: string
  head: string
  level: VerifyRiskLevel
  followup?: boolean
  onChild?: (session: ReviewSession) => void
}

interface ReviewRunner {
  readonly ctx: Context
  readonly input: VerifierRunInput
  readonly command: string
  readonly sessions: ReviewSession[]
  readonly usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number }
  readonly invoke: (verb: string, params: Record<string, string | boolean>) => Promise<unknown>
}

export function reviewerCommand(bin: string, engine: VerifierRunInput["engine"], model?: string) {
  const argv =
    engine === "claude"
      ? [bin, "--tools", "Read,Grep,Glob", "--strict-mcp-config", "--permission-mode", "dontAsk"]
      : [bin, "--sandbox", "read-only", "--ask-for-approval", "never"]
  const command = quoteShellArgv(argv, { bareSafe: true })
  if (resolveCommandProtocol(command) === engine) return command
  return quoteShellArgv(withEngineHostedArgs(withEngineModel(argv, engine, model), engine), { bareSafe: true })
}

async function pollReviewReply(
  runner: ReviewRunner,
  taskId: string,
  title: string,
  token: string,
  deadline: number,
): Promise<{ raw: unknown; usage: Message["usage"] }> {
  let titled = false
  while (Date.now() < deadline) {
    let page: ReadOutputEnvelope | undefined
    try {
      page = (await runner.invoke("read-output", {
        "task-id": taskId,
        source: "history",
        limit: "8",
      })) as ReadOutputEnvelope
    } catch (e) {
      if (!(e instanceof ApiError && e.code === "HISTORY_REQUIRED")) throw e
    }
    if (page?.history) {
      if (!titled && page.history.messages.some((m) => (m as Message).role === "assistant")) {
        await runner.ctx.client.request("task.rename", { taskId, title })
        titled = true
      }
      const reply = assistantReply(page.history.messages as Message[], token)
      if (reply) return reply
    }
    await delay(Math.min(1500, Math.max(0, deadline - Date.now())))
  }
  await runner.invoke("interrupt", { "task-id": taskId }).catch(() => undefined)
  throw Error("Review timed out")
}

async function runReviewSession<T>(
  runner: ReviewRunner,
  role: string,
  prompt: string,
  parse: (value: unknown) => T,
  label: (result: T) => string,
): Promise<T> {
  const { ctx, input, command, sessions, usage, invoke } = runner
  const engine = input.engine
  const title = `${ctx.followup ? "Re-review · " : ""}${ctx.followup && role === "Review" ? "Combined" : role} · ${engine} · ${ctx.head.slice(0, 8)}`
  const token = `RESULT-${randomUUID()}`
  const text = [
    `Independent ${role} review of ${ctx.head}. Read only. Repository: ${input.cwd}`,
    prompt,
    `First give the user a short human-readable conclusion in the language of the task. End your final assistant text block with the literal marker ${token} then the requested JSON object. No markdown, no commentary after JSON. Use fewer than 10000 characters. Do not use any reporting tool.`,
  ].join("\n")
  const { taskId } = await ctx.client.request<{ taskId: string }>("task.spawn", {
    parentTaskId: ctx.parent,
    worktree: false,
    prompt: text,
    title,
    vendor: engine,
    command,
    ...(input.model ? { model: input.model } : {}),
  })
  const session = { role, engine, taskId, verdict: "Running" }
  sessions.push(session)
  ctx.onChild?.(session)
  const deadline = Date.now() + (input.timeoutMs ?? 180000)
  try {
    const sent = (await invoke("send", { "task-id": taskId, plain: true, prompt: text })) as { delivered?: boolean }
    if (!sent.delivered) throw Error("Review prompt was not delivered")
    const reply = await pollReviewReply(runner, taskId, title, token, deadline)
    const result = parse(reply.raw)
    session.verdict = label(result)
    usage.inputTokens += reply.usage?.input_tokens ?? 0
    usage.outputTokens += reply.usage?.output_tokens ?? 0
    usage.cachedInputTokens += reply.usage?.cache_read_input_tokens ?? 0
    return result
  } catch (e) {
    session.verdict = "Error"
    throw Error(`${role} session ${taskId}: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    await ctx.client.request("task.rename", { taskId, title: `${session.verdict} · ${title}` })
  }
}

export async function visibleReview(ctx: Context, input: VerifierRunInput): Promise<VerifierRunResult> {
  const start = Date.now()
  const priorities = projectPriorities(input.cwd)
  const engine = input.engine
  const bin = whichNow(engine)
  if (!bin) throw Error(`Review engine missing: ${engine}`)
  const command = reviewerCommand(bin, engine, input.model)
  const { runVerb } = await import("../runtime/invoke.ts")
  const runner: ReviewRunner = {
    ctx,
    input,
    command,
    sessions: [],
    usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
    invoke: (verb, params) => runVerb(verb, { params }, { client: ctx.client }),
  }

  const tracks: readonly ReviewTrack[] = ctx.level === "L2" ? reviewTracks : ["Review"]
  const reports = await Promise.allSettled(
    tracks.map((track) =>
      runReviewSession(
        runner,
        track,
        [
          reviewerPolicy(track, priorities),
          input.prompt,
          `Review only your assigned focus. Return this schema: ${JSON.stringify(VERIFY_OUTPUT_SCHEMA)}`,
        ].join("\n"),
        parseReview,
        (r) => r.verdict,
      ),
    ),
  )
  const outputs: VerifyModelOutput[] = reports.map((r) => {
    if (r.status === "rejected") throw r.reason
    return r.value
  })
  const candidates = outputs.flatMap((o) => o.findings)
  const decisions = candidates.length
    ? await runReviewSession(
        runner,
        "Validate",
        [
          reviewerPolicy("Review", priorities),
          "Act as a fresh independent validator. Check each numbered candidate against the actual files and diff. Reject duplicates, pre-existing issues and unsubstantiated claims. Do not invent new findings.",
          input.prompt.slice(0, input.prompt.indexOf("Follow this strict dual-track")),
          input.prompt.slice(input.prompt.indexOf("=== DIFF STAT ===")),
          JSON.stringify(candidates.map((f, i) => ({ ...f, index: i + 1 }))),
          'Output {"decisions":[{"index":1,"confirmed":true,"reason":"specific code evidence"}]} with one decision per candidate.',
        ].join("\n"),
        (raw) => parseDecisions(raw, candidates.length),
        (d) => `${d.filter((r) => r.confirmed).length} confirmed`,
      )
    : []
  return {
    model: input.model ?? null,
    elapsedMs: Date.now() - start,
    usage: runner.usage,
    output: mergeReviews(outputs, decisions),
    sessions: runner.sessions,
    decisions,
    candidates,
  }
}
