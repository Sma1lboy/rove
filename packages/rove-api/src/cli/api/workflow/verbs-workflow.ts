import { readFileSync } from "node:fs"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { workflowLimits } from "@sma1lboy/rove-core/state/prefs/workflow-limits.ts"
import type { WorkflowLimits } from "@sma1lboy/rove-daemon/daemon/contracts/workflow-contracts.ts"
import { compileWorkflow } from "@sma1lboy/rove-daemon/daemon/workflow/script.ts"
import { daemonOf, parseJsonFlag, simpleRpc } from "../handlers/handler-helpers.ts"
import { ownSession } from "../runtime/dispatcher.ts"
import { ApiError, type FlagSpec, type VerbContext, type VerbSpec, helpStep } from "../verbs/types.ts"

const LARGE_RUN = 25

const RUN: FlagSpec = {
  name: "run",
  type: "string",
  required: true,
  placeholder: "RUN_ID",
  description: "Run id (`wf-…`, from `workflow-run` or `workflow-status`).",
}

const fileFlag = (required: boolean, description: string): FlagSpec => ({
  name: "file",
  type: "string",
  file: "sent",
  required,
  placeholder: "PATH",
  description,
})

const argsFlag = (description: string): FlagSpec => ({
  name: "args",
  type: "string",
  placeholder: "JSON",
  description,
})

function readScript(ctx: VerbContext, verb: string): string | undefined {
  const file = ctx.args.str("file")
  if (file === undefined) return undefined
  let script: string
  try {
    script = file === "-" ? readFileSync(0, "utf8") : ctx.args.readSent(ctx.args.requirePath("file"))
  } catch (err) {
    throw new ApiError(`cannot read --file ${file}: ${errorMessage(err)}`, "BAD_FLAG", helpStep(verb))
  }
  if (!script.trim()) throw new ApiError(`--file ${file} is empty`, "BAD_FLAG", helpStep(verb))
  try {
    compileWorkflow(script)
  } catch (err) {
    throw new ApiError(`the script does not parse: ${errorMessage(err)}`, "BAD_SCRIPT", {
      hint: "write plain JavaScript: no import or type annotations, no export except `export const meta = { … }` as the first statement; await and return work at the top level",
    })
  }
  return script
}

function readArgs(ctx: VerbContext, verb: string): Record<string, unknown> {
  const raw = ctx.args.str("args")
  return raw === undefined ? {} : { args: parseJsonFlag(raw, "args", verb) }
}

export function estimateLine(script: string, limits: WorkflowLimits): string {
  const calls = script.match(/\bagent\s*\(/g)?.length ?? 0
  const engines = [...new Set([...script.matchAll(/\bengine\s*:\s*["'`]([\w.-]+)["'`]/g)].map((found) => found[1]))]
  const asked = (key: string): number =>
    Number(
      new RegExp(`\\bbudget\\s*\\(\\s*\\{[^}]*\\b${key}\\s*:\\s*(\\d+)`).exec(script)?.[1] ?? Number.POSITIVE_INFINITY,
    )
  const agents = Math.min(limits.agents, asked("agents"))
  const parallel = Math.min(limits.parallel, asked("parallel"))
  const repeats = /\b(for|while|parallel|pipeline|map|forEach|function)\b|=>/.test(script)
  const most = repeats ? agents : Math.min(agents, calls)
  return [
    `Estimate: agent() is written ${calls} time(s)${repeats ? ", and loops or functions may repeat it" : ""}`,
    `engines ${engines.join(", ") || "the calling session's, or chosen at run time"}`,
    `at most ${agents} agent() calls, ${parallel} at once`,
    ...(most >= LARGE_RUN ? ["this can become a large run; budget({ agents: N }) lowers the limit"] : []),
  ].join("; ")
}

function announce(script: string): void {
  process.stderr.write(`${estimateLine(script, workflowLimits())}\n`)
}

async function workflowRun(ctx: VerbContext): Promise<unknown> {
  const script = readScript(ctx, "workflow-run") ?? ""
  const args = readArgs(ctx, "workflow-run")
  const cwd = ctx.caller.cwd ?? process.cwd()
  const repo = await ctx.runtime.resolveRepoRoot(ctx.args.path("repo") ?? cwd)
  const origin = await ownSession(daemonOf(ctx))
  announce(script)
  return simpleRpc(ctx, "workflow.run", {
    script,
    ...args,
    repo,
    cwd,
    ...(origin ? { origin: { taskId: origin.taskId, tabId: origin.tabId } } : {}),
  })
}

async function workflowResume(ctx: VerbContext): Promise<unknown> {
  const script = readScript(ctx, "workflow-resume")
  const args = readArgs(ctx, "workflow-resume")
  if (script !== undefined) announce(script)
  return simpleRpc(ctx, "workflow.resume", {
    run: ctx.args.require("run"),
    ...(script === undefined ? {} : { script }),
    ...args,
  })
}

export const WORKFLOW_VERBS: readonly VerbSpec[] = [
  {
    name: "workflow-run",
    brief: "Run a JavaScript workflow that starts and awaits agent sessions.",
    group: "drive",
    cliOnly: true,
    summary:
      "Run a JavaScript workflow in the background. The script calls agent(), parallel(), pipeline(), ask(), phase(), log() and budget(); every agent() is a real Rove session you can open. The script runs with your own permissions: it is not a sandbox. Progress is saved, so a daemon restart continues the run. Returns { runId, status, limits } at once and prints a one-line size estimate on stderr. When the run is done, failed or paused, the calling session gets one message with the result or the reason: end your turn and wait for it, do not poll.",
    flags: [
      fileFlag(true, "The script (`-` = stdin). Plain JavaScript; top-level await and return work."),
      argsFlag("Value the script reads as `args`."),
      {
        name: "repo",
        type: "string",
        placeholder: "PATH",
        description: "Repo the agents work in. Default: the repo of $PWD.",
      },
    ],
    handler: workflowRun,
  },
  {
    name: "workflow-status",
    brief: "Show one workflow run step by step, or list recent runs.",
    group: "drive",
    cliOnly: true,
    summary:
      "Show one workflow run: name, status, reason, result, log lines and every step with its label, phase, session (`taskId`), status, reason and result. Without --run, lists the 20 newest runs as { runs } without their steps.",
    flags: [{ ...RUN, required: false }],
    handler: (ctx) => {
      const run = ctx.args.str("run")
      return simpleRpc(ctx, "workflow.status", run ? { run } : {})
    },
  },
  {
    name: "workflow-stop",
    brief: "Stop a workflow run, or one of its steps.",
    group: "drive",
    cliOnly: true,
    summary:
      "Stop a workflow run and the sessions it is waiting for, or only one step. Worktrees, commits and finished results stay, and `workflow-resume` continues from there. On another machine the running turn is interrupted.",
    flags: [
      RUN,
      {
        name: "step",
        type: "string",
        placeholder: "STEP",
        description: "Stop only this step (`steps[].step` in `workflow-status`); the rest of the run goes on.",
      },
    ],
    handler: (ctx) => {
      const step = ctx.args.str("step")
      return simpleRpc(ctx, "workflow.stop", { run: ctx.args.require("run"), ...(step ? { step } : {}) })
    },
  },
  {
    name: "workflow-resume",
    brief: "Continue a paused, stopped or failed workflow run.",
    group: "drive",
    cliOnly: true,
    summary:
      "Continue a paused, stopped or failed workflow run. The script runs again from the top, and every step whose place and input are unchanged returns its saved result instead of running again. With --file, a changed script keeps the unchanged steps before the first difference and runs the rest anew. Steps that were cut off or blocked, and a failed step that ended the run, continue in their own session. Plain JavaScript side effects in the script run again.",
    flags: [
      RUN,
      fileFlag(false, "A changed script to continue with (`-` = stdin). Default: the script of the run."),
      argsFlag("A changed value for `args`. Default: the value of the run."),
    ],
    handler: workflowResume,
  },
]
