import {
  DELIVERY_OUTCOMES,
  DELIVERY_SUMMARY_MAX_CHARS,
  MAX_DELIVERIES_PER_TASK,
  RECENT_DELIVERIES_DEFAULT_LIMIT,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { assertNotEmptyDoneReport } from "../../review/empty-success-guard.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../../verbs/types.ts"
import { daemonOf, simpleRpc } from "../handler-helpers.ts"
import { type ReportBody, readReportBody } from "./report-body.ts"

const FIELD_FLAGS = ["delivery", "outcome", "summary", "next"] as const

function readBody(ctx: VerbContext): ReportBody {
  const json = ctx.args.str("json")
  const evidence = ctx.args.list("evidence")
  if (json === undefined) {
    return {
      delivery: ctx.args.str("delivery"),
      outcome: ctx.args.str("outcome"),
      summary: ctx.args.str("summary"),
      evidence,
      next: ctx.args.str("next"),
    }
  }
  if (FIELD_FLAGS.some((f) => ctx.args.str(f) !== undefined) || evidence.length > 0) {
    throw new ApiError("pass --json OR the individual flags, not both", "BAD_FLAG")
  }
  return readReportBody(json, (path) => ctx.args.readSent(path))
}

async function report(ctx: VerbContext): Promise<unknown> {
  const body = readBody(ctx)
  if (!body.delivery) throw new ApiError("--delivery is required", "MISSING_FLAG")
  if (!body.outcome || !(DELIVERY_OUTCOMES as readonly string[]).includes(body.outcome)) {
    throw new ApiError(`--outcome must be one of ${DELIVERY_OUTCOMES.join("|")}`, "MISSING_FLAG")
  }
  if (!body.summary?.trim()) throw new ApiError("--summary is required", "MISSING_FLAG")
  if (body.summary.length > DELIVERY_SUMMARY_MAX_CHARS) {
    throw new ApiError(
      `summary is ${body.summary.length} characters; the cap is ${DELIVERY_SUMMARY_MAX_CHARS}`,
      "RESPONSE_TOO_LARGE",
      { hint: "Summarize: lead with the conclusion, put the detail in --evidence (commits, PR urls, paths)." },
    )
  }
  await assertNotEmptyDoneReport(daemonOf(ctx), ctx, {
    delivery: body.delivery,
    outcome: body.outcome,
    summary: body.summary,
    evidence: body.evidence,
    next: body.next,
  })
  const res = (await simpleRpc(ctx, "delivery.report", {
    deliveryId: body.delivery,
    outcome: body.outcome,
    summary: body.summary,
    ...(body.evidence?.length ? { evidence: body.evidence } : {}),
    ...(body.next ? { next: body.next } : {}),
  })) as { delivery: unknown }
  if (res.delivery === null) {
    throw new ApiError(`no delivery ${body.delivery}`, "DELIVERY_NOT_FOUND", {
      hint: "Copy the id from the [ROVE] report line of the prompt you were given; `deliveries --task-id <id>` lists them.",
    })
  }
  return res
}

export const REPORT_VERB: VerbSpec = {
  name: "report",
  group: "drive",
  summary: `Close the report a delivered prompt asked for. Run it as the LAST step of the turn, before you stop: a turn that ends without it is flagged \`report_missing\` in the owner's Inbox (a [ROVE ROUTINE] turn with nothing to report just stops: its delivery goes \`quiet\`). --delivery is the id in the prompt's [ROVE] / [ROVE ROUTINE] line. Re-reporting replaces the earlier report; a late report on a flagged delivery clears the flag. --summary ≤ ${DELIVERY_SUMMARY_MAX_CHARS} chars; put commits, PR urls, test results and paths in repeatable --evidence, and what the next tick should do in --next. Use --json - (stdin) for text with quotes or backticks. \`--outcome done\` on a \`send\` delivery from a managed task whose branch has 0 commits is REFUSED (EMPTY_SUCCESS_REPORT) — commit first, or pass --allow-empty when the task genuinely produced no commits.`,
  flags: [
    { name: "delivery", type: "string", placeholder: "ID", description: "Delivery id, e.g. d-41." },
    {
      name: "outcome",
      type: "enum",
      values: DELIVERY_OUTCOMES,
      placeholder: "O",
      description:
        "done = finished what was asked; partial = some of it; blocked = needs the owner or an external fix; failed = tried and could not.",
    },
    { name: "summary", type: "string", placeholder: "TEXT", description: "What was done (or why not)." },
    {
      name: "evidence",
      type: "string",
      placeholder: "X",
      repeatable: true,
      description: "A commit, PR url, test command + result, or file path. Repeat the flag for several.",
    },
    { name: "next", type: "string", placeholder: "TEXT", description: "What the next tick should do." },
    {
      name: "allow-empty",
      type: "bool",
      required: false,
      description:
        "Report `done` from a task with zero commits (EMPTY_SUCCESS_REPORT is refused otherwise, on a `send` delivery). For work that legitimately produces no commits — an investigation, a review, a question answered.",
    },
    {
      name: "json",
      type: "string",
      file: "sent",
      placeholder: "PATH",
      description:
        "Read {delivery, outcome, summary, evidence?, next?} as JSON from this file (`-` = stdin) instead of the flags.",
    },
  ],
  handler: report,
}

export const DELIVERIES_VERB: VerbSpec = {
  name: "deliveries",
  brief: "List armed deliveries and their reports, for one task or every session.",
  group: "read",
  summary: `A task's armed deliveries, newest first (newest ${MAX_DELIVERIES_PER_TASK} are kept). Without --task-id, one call returns those of every session, archived ones too, each row with its taskId. --since-days keeps the recent ones, for one task or all. Either way the reply is last touched first and adds \`total\`, and \`truncated\`: true when --limit left some out. Each row has its status awaiting|reported|missing|skipped, the report (outcome, summary, evidence, next) and, for missing, why (cause turn-complete|turn-failed|engine-dead|stalled|interrupted|session-end|rate-limited + note; rate-limited raises no Inbox row and does not block) plus dismissedAt once the owner dismissed it (a missing send blocks \`send --if-runnable\` and routine ticks until a late report or that dismissal. Routine misses retry with backoff). A skipped row is a \`send --if-runnable\` tick should-run refused: \`skipped\` is the verdict {reason, detail?, until?, gateIds?}, \`repeats\` how many identical refusals (same tab, same reason) the one row stands for. The per-tick log a loop prompt should read instead of a growing MEMO file.`,
  flags: [
    { name: "task-id", type: "string", placeholder: "ID", description: "Only this task's (default: every session's)." },
    {
      name: "since-days",
      type: "int",
      placeholder: "N",
      description: "Only those sent, reported or ended in the last N days (1 = 24 hours).",
    },
    {
      name: "limit",
      type: "int",
      placeholder: "N",
      description: `At most N entries (default: all retained with --task-id alone, else ${RECENT_DELIVERIES_DEFAULT_LIMIT}).`,
    },
  ],
  handler: async (ctx) => {
    const taskId = ctx.args.present("task-id") ? ctx.args.require("task-id") : undefined
    const sinceDays = ctx.args.int("since-days")
    const limit = ctx.args.int("limit")
    return simpleRpc(ctx, taskId && sinceDays === undefined ? "delivery.list" : "delivery.recent", {
      ...(taskId ? { taskId } : {}),
      ...(sinceDays !== undefined ? { sinceDays } : {}),
      ...(limit !== undefined ? { limit } : {}),
    })
  },
}
