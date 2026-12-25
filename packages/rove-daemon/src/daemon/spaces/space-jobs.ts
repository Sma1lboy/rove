import { randomUUID } from "node:crypto"
import {
  SPACE_LIMITS,
  type SpaceActor,
  type SpaceDeclaration,
  SpaceError,
  type SpaceJob,
  type SpaceJobView,
  type SpaceRequests,
  type SpaceRun,
  type SpaceSession,
  checkSpaceParams,
  hasFreeText,
  spaceJobTerms,
  spaceLinkOf,
  spacePress,
  spacePrompt,
} from "@sma1lboy/rove-mod-sdk/contract"
import { type DispatchDeps, dispatchAutomation } from "../automations/automation-dispatch.ts"
import type { DaemonTask } from "../contracts/contracts.ts"
import { GATE_CONTEXT_MAX, GATE_PRESS_RUN, type GateStatus } from "../contracts/gate-contracts.ts"
import type { DaemonHandlerContext } from "../handlers/handlers.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized } from "../infra/json-file.ts"
import type { DaemonRuntimeAdapter, SpacePressText } from "../runtime/runtime.ts"
import type { GatesStore } from "../stores/gates-store.ts"
import type { TaskStatus } from "../tasks/row-status.ts"
import type { RunAsk } from "./run-table.ts"
import type { SpaceStore } from "./space-store.ts"

export interface SpaceWork extends DispatchDeps {
  readonly gates: Pick<GatesStore, "undeliveredFor" | "carryWithSend" | "markDelivered" | "raise">
  readonly runtime: DispatchDeps["runtime"] & Pick<DaemonRuntimeAdapter, "spacePressText">
}

export const workOf = (ctx: DaemonHandlerContext): SpaceWork => ({
  orch: ctx.orch,
  runtime: ctx.runtime,
  link: () => ctx.selfLink,
  gates: ctx.gates,
})

export interface JobSpace {
  readonly space: string
  readonly said: SpaceDeclaration
  readonly store: SpaceStore
}

export interface Press {
  readonly actor: SpaceActor
  readonly job: string
  readonly params: unknown
  readonly confirmed: boolean
}

const OWNER_PAGE = "owner's page"
const NOT_STARTED = "the session did not start"

const inOneLine = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${c.codePointAt(0)?.toString(16)}}`)

const nameToShow = ({ name }: SpaceRun["by"]): string | null =>
  name.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, "").trim() || null

function jobOf({ said }: JobSpace, id: string): SpaceJob {
  const job = said.jobs.find((one) => one.id === id)
  if (!job) throw new SpaceError("SPACE_NOT_FOUND", `this space has no job ${id.slice(0, 64)}`)
  return job
}

const isAllowed = ({ said, store }: JobSpace, job: SpaceJob): boolean =>
  !hasFreeText(job) && store.runs.allowedTerms(job.id) === spaceJobTerms(said, job)

const jobView = (at: JobSpace, job: SpaceJob): SpaceJobView => ({
  id: job.id,
  label: job.label,
  params: job.params,
  allowed: isAllowed(at, job),
})
export const jobViews = (at: JobSpace): SpaceJobView[] => at.said.jobs.map((job) => jobView(at, job))

export function allowJob(at: JobSpace, id: string, allowed: boolean): SpaceJobView[] {
  const job = jobOf(at, id)
  if (allowed && hasFreeText(job))
    throw new SpaceError("SPACE_FORBIDDEN", "a job that takes free text is always asked about")
  at.store.runs.allow(job.id, allowed ? spaceJobTerms(at.said, job) : null)
  return jobViews(at)
}

function whatToReview(
  job: SpaceJob,
  params: Readonly<Record<string, string | number>>,
  sessions: readonly SpaceSession[],
  words: SpacePressText,
): string {
  const filled = Object.entries(params).map(([name, value]) => {
    const session = job.params[name]?.type === "session" ? sessions.find((one) => one.id === value) : undefined
    return `${name}: ${inOneLine(JSON.stringify(session?.title ?? value))}`
  })
  const withPrompt = (prompt: string) => [...filled, ...(filled.length > 0 ? [""] : []), prompt].join("\n")
  const text = withPrompt(`${words.prompt}\n${job.prompt}`)
  if (text.length <= GATE_CONTEXT_MAX) return text
  const short = withPrompt(words.promptHidden)
  if (short.length > GATE_CONTEXT_MAX)
    throw new SpaceError("SPACE_BAD_PARAMS", "that is more text than the owner can be shown")
  return short
}

export class SpaceJobs {
  constructor(
    private readonly on: {
      readonly said: (space: string, run: SpaceRun) => void
      readonly began: () => void
      readonly now: () => number
    },
  ) {}

  async press(
    at: JobSpace,
    { actor, job: id, params: raw, confirmed }: Press,
    sessions: readonly SpaceSession[],
    work: SpaceWork,
  ): Promise<SpaceRequests["space.run"]["out"]> {
    const job = jobOf(at, id)
    const params = checkSpaceParams(job, raw, (session) => sessions.some((one) => one.id === session))
    const guest = actor.role !== "owner"
    if (guest) at.store.markShared()
    const { shared } = at.store
    const does = spacePress({ role: actor.role, job, allowed: isAllowed(at, job), shared })
    if (does === "refuse") throw new SpaceError("SPACE_FORBIDDEN", "this link can only look")
    const prompt = spacePrompt(job, params)
    if (does === "confirm" && !confirmed)
      return { state: "confirm", job: jobView(at, job), prompt, params, mayAllow: !hasFreeText(job) }

    const words = work.runtime.spacePressText({ name: nameToShow(actor.by), space: at.said.title, job: job.label })
    const review = does === "ask-owner" ? whatToReview(job, params, sessions, words) : ""
    const source = guest ? spaceLinkOf(actor.by) : shared && !confirmed ? OWNER_PAGE : null
    if (source !== null && at.store.runs.countOf(source) >= SPACE_LIMITS.linkRunsWaiting)
      throw new SpaceError("SPACE_RUNS_WAITING", `${SPACE_LIMITS.linkRunsWaiting} are not finished yet`)
    const retryMs =
      source === null || does !== "run" ? 0 : at.store.runs.msUntilNextStart(source, SPACE_LIMITS.linkRunsPerHour)
    if (retryMs > 0)
      throw new SpaceError("SPACE_SLOW_DOWN", `at most ${SPACE_LIMITS.linkRunsPerHour} an hour without asking`, {
        retryMs,
      })
    const state = does === "ask-owner" ? "waiting" : "started"
    const run: SpaceRun = { id: randomUUID(), job: job.id, by: actor.by, state, at: this.on.now() }
    const ask: RunAsk = { label: job.label, repo: job.repo, session: job.session, prompt }
    at.store.runs.add(run, ask, source)
    this.on.said(at.space, run)
    if (state === "started") this.start(at, run.id, ask, work)
    else await this.askOwner(at, run, ask, { ...words, review }, work)
    return { state, run }
  }

  private async askOwner(
    at: JobSpace,
    run: SpaceRun,
    ask: RunAsk,
    card: SpacePressText & { readonly review: string },
    work: SpaceWork,
  ): Promise<void> {
    try {
      const host = await this.ownSession(at, ask, work)
      const gate = await work.gates.raise({
        taskId: host.id,
        question: card.question,
        context: card.review,
        options: [
          { key: GATE_PRESS_RUN, label: card.run },
          { key: "decline", label: card.decline },
        ],
        press: { space: at.space, run: run.id },
      })
      at.store.runs.setGate(run.id, gate.id)
    } catch (err) {
      this.move(at, run.id, "waiting", "failed", "the owner could not be asked")
      throw err
    }
  }

  decide(at: JobSpace, id: string, approved: boolean, work: SpaceWork): boolean {
    if (!approved) return this.move(at, id, "waiting", "declined")
    const ask = at.store.runs.get(id)?.ask
    if (!ask || !this.move(at, id, "waiting", "started")) return false
    this.start(at, id, ask, work)
    return true
  }

  private move(at: JobSpace, id: string, ...change: [SpaceRun["state"], SpaceRun["state"], string?]): boolean {
    const run = at.store.runs.move(id, ...change)
    if (run) this.on.said(at.space, run)
    return run !== undefined
  }

  private ownSession(at: JobSpace, { repo }: RunAsk, work: SpaceWork): Promise<DaemonTask> {
    return serialized(`space-session:${at.space}`, async () => {
      const known = at.store.runs.ownSession(repo)
      const task = known === undefined ? undefined : work.orch.getTask(known)
      if (task && !task.deletion && !task.archived) return task
      const made = await work.orch.createTask({ repo, title: at.said.title })
      at.store.runs.addSession(made.id, repo)
      return made
    })
  }

  private start(at: JobSpace, id: string, ask: RunAsk, work: SpaceWork): void {
    this.dispatch(at, id, ask, work).catch((err) => {
      logDaemonError("space-run", err)
      try {
        this.move(at, id, "started", "failed", NOT_STARTED)
      } catch (closed) {
        logDaemonError("space-run", closed)
      }
    })
  }

  private async dispatch(at: JobSpace, id: string, ask: RunAsk, work: SpaceWork): Promise<void> {
    const own = ask.session === "own"
    const task = own
      ? await this.ownSession(at, ask, work)
      : await work.orch.createTask({ repo: ask.repo, title: ask.label })
    if (!own) at.store.runs.addSession(task.id, null)
    const run = at.store.runs.setSession(id, task.id)
    if (run) this.on.said(at.space, run)
    let began = 0
    const outcome = await serialized(`space-dispatch:${task.id}`, () => {
      began = this.on.now()
      const current = work.orch.getTask(task.id) ?? task
      const stamp = new Date(began).toISOString()
      return dispatchAutomation(
        { ...work, createTask: async () => current },
        {
          id: `space:${at.space}`,
          name: ask.label,
          repo: ask.repo,
          prompt: ask.prompt,
          persistentSession: true,
          ...(current.worktreePath ? { sessionTaskId: task.id } : {}),
          enabled: true,
          missedRunGraceMinutes: 0,
          createdAt: stamp,
          updatedAt: stamp,
        },
      )
    })
    if (outcome.status !== "dispatched" && outcome.status !== "revived") throw new Error(outcome.error ?? NOT_STARTED)
    at.store.runs.setBegan(id, began)
    this.on.began()
  }

  recover(at: JobSpace, gateStatus: (id: string) => GateStatus | undefined): void {
    for (const { run, gate, began } of at.store.runs.unfinished()) {
      if (run.state === "started" && began === null)
        this.move(at, run.id, "started", "failed", "Rove restarted before it began")
      if (run.state === "waiting" && (gate === null || gateStatus(gate) !== "open"))
        this.move(at, run.id, "waiting", "failed", "Rove restarted before it began")
    }
  }

  settle(
    at: JobSpace,
    tasks: readonly Pick<DaemonTask, "id">[],
    statuses: Readonly<Record<string, TaskStatus>>,
    gateStatus: (id: string) => GateStatus | undefined,
  ): void {
    for (const { run, gate, began } of at.store.runs.unfinished()) {
      if (run.state === "waiting" && gate !== null && (gateStatus(gate) ?? "withdrawn") === "withdrawn")
        this.move(at, run.id, "waiting", "declined")
      if (run.state !== "started" || began === null || run.session === undefined) continue
      if (!tasks.some(({ id }) => id === run.session)) {
        this.move(at, run.id, "started", "failed", "its session was removed")
        continue
      }
      const status = statuses[run.session]?.task
      if (!status || status.since < began) continue
      if (status.state === "turn_complete") this.move(at, run.id, "started", "done")
      else if (status.state === "error" || status.state === "dead")
        this.move(at, run.id, "started", "failed", "its session stopped with an error")
    }
  }
}
