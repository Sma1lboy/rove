import type { Delivery } from "../contracts/delivery-contracts.ts"
import type { WorkflowLimits, WorkflowRun } from "../contracts/workflow-contracts.ts"
import type { GatesStore } from "../stores/gates-store.ts"

export type ApiParam = string | boolean

export interface WorkflowTiming {
  readonly tickMs: number
  readonly idleMs: number
  readonly settleMs: number
  readonly retryMs: number
  readonly closeMs: number
}

export const WORKFLOW_TIMING: WorkflowTiming = {
  tickMs: 1_000,
  idleMs: 30 * 60_000,
  settleMs: 3_000,
  retryMs: 15_000,
  closeMs: 60_000,
}

export interface SessionFacts {
  readonly head: string | null
  readonly dirty: boolean
}

export interface KnownPr {
  readonly name: string
  readonly state: string
  readonly headSha?: string
}

export interface WorkflowHost {
  readonly timing: WorkflowTiming
  readonly gates: Pick<GatesStore, "get" | "list" | "raise" | "withdraw">
  readonly apiCommand: string
  api(
    verb: string,
    params: Readonly<Record<string, ApiParam>>,
    route?: { readonly machine?: string; readonly once?: string },
  ): Promise<Record<string, unknown>>
  deliveries(taskId: string, machine?: string): Promise<readonly Delivery[]>
  findTask(groupId: string, machine?: string): Promise<string | undefined>
  facts(taskId: string, machine?: string): Promise<SessionFacts>
  pullRequests(taskId: string, machine?: string): Promise<readonly KnownPr[]>
  stopEngine(taskId: string): Promise<void>
  engineBusy(taskId: string): boolean
  limits(): WorkflowLimits
  workerArgv(runId: string): readonly string[]
}

export interface WorkflowContext {
  readonly run: WorkflowRun
  readonly host: WorkflowHost
  save(): Promise<void>
}

export const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export function startFailureOf(err: unknown): string {
  const cause = (err as { failure?: { cause?: unknown } } | null)?.failure?.cause
  return typeof cause === "string" ? cause : ""
}

export function codeOf(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === "string" ? code : ""
}
