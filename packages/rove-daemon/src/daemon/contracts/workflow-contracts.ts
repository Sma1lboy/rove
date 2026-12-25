import type { GateOption } from "./gate-contracts.ts"

export const WORKFLOW_ITEMS_MAX = 4096
export const WORKFLOW_AGENTS_DEFAULT = 100
export const WORKFLOW_ASKS_MAX = 100
export const WORKFLOW_CALLS_MAX = 20_000
export const WORKFLOW_CLOCK_MAX = 10_000

export type WorkflowRunStatus = "running" | "paused" | "stopping" | "stopped" | "failed" | "done"

export type WorkflowStepStatus =
  | "queued"
  | "held"
  | "launching"
  | "running"
  | "asking"
  | "blocked"
  | "stopping"
  | "stopped"
  | "failed"
  | "done"

export type WorkflowShape = string | readonly [WorkflowShape] | { readonly [key: string]: WorkflowShape }

export type WorkflowTree = string | { readonly at: string }

export interface WorkflowLimits {
  readonly parallel: number
  readonly agents: number
}

export interface WorkflowAgent {
  readonly engine?: string
  readonly model?: string
  readonly effort?: string
  readonly profile?: string
  readonly machine?: string
  readonly tree?: WorkflowTree
  readonly mode: "read" | "write"
  readonly prompt: string
  readonly input?: unknown
  readonly schema?: WorkflowShape
  readonly jsonSchema?: Readonly<Record<string, unknown>>
  readonly direct?: true
}

export interface WorkflowMeta {
  readonly name: string
  readonly description?: string
  readonly phases?: readonly { readonly title: string; readonly detail?: string }[]
}

export interface WorkflowQuestion {
  readonly question: string
  readonly options: readonly GateOption[]
  readonly answersWithLabel: boolean
}

export type WorkflowCall =
  | { readonly kind: "agent"; readonly agent: WorkflowAgent }
  | { readonly kind: "ask"; readonly ask: WorkflowQuestion }
  | { readonly kind: "group"; readonly count: number }

export interface WorkflowFact {
  readonly head: string | null
  readonly dirty: boolean
  readonly at: number
}

export interface WorkflowStep {
  readonly id: string
  readonly key: string
  readonly print: string
  readonly call: WorkflowCall
  readonly startedAt: string
  phase?: string
  label?: string
  status: WorkflowStepStatus
  rev: number
  turn: number
  endedAt?: string
  note?: string
  stale?: boolean
  superseded?: boolean
  attempted?: boolean
  again?: boolean
  cut?: boolean
  halt?: boolean
  nudged?: boolean
  machine?: string
  taskId?: string
  deliveryId?: string
  say?: string
  judged?: string
  fact?: WorkflowFact
  shown?: string
  from?: string
  vetted?: boolean
  cleared?: readonly string[]
  retryAt?: number
  closeAt?: number
  gateId?: string
  value?: unknown
}

export interface WorkflowOrigin {
  readonly taskId: string
  readonly tabId: string
  readonly engine?: string
}

export interface WorkflowRun {
  readonly version: 1
  readonly id: string
  readonly repo: string
  readonly cwd: string
  readonly origin?: WorkflowOrigin
  readonly createdAt: string
  updatedAt: string
  status: WorkflowRunStatus
  script: string
  args: unknown
  rev: number
  nextStep: number
  steps: WorkflowStep[]
  clock: Record<string, number>
  logs: string[]
  meta?: WorkflowMeta
  phase?: string
  reason?: string
  failedStep?: string
  result?: unknown
  output?: string
  workerPid?: number
  notice?: { readonly text: string; readonly once: string; tries: number; anyTab?: boolean }
  notices: number
}

export interface WorkflowStepView {
  readonly step: string
  readonly kind: WorkflowCall["kind"]
  readonly status: WorkflowStepStatus
  readonly label?: string
  readonly phase?: string
  readonly engine?: string
  readonly model?: string
  readonly machine?: string
  readonly mode?: "read" | "write"
  readonly tree?: WorkflowTree
  readonly question?: string
  readonly taskId?: string
  readonly gateId?: string
  readonly reason?: string
  readonly superseded?: true
  readonly result?: unknown
  readonly startedAt: string
  readonly endedAt?: string
}

export interface WorkflowRunView {
  readonly runId: string
  readonly status: WorkflowRunStatus
  readonly repo: string
  readonly name?: string
  readonly description?: string
  readonly phases?: WorkflowMeta["phases"]
  readonly phase?: string
  readonly reason?: string
  readonly result?: unknown
  readonly output?: string
  readonly agents: number
  readonly limits: WorkflowLimits
  readonly createdAt: string
  readonly updatedAt: string
  readonly logs?: readonly string[]
  readonly steps?: readonly WorkflowStepView[]
}

export type WorkerMessage =
  | { readonly t: "ready" }
  | {
      readonly t: "step"
      readonly key: string
      readonly print: string
      readonly over?: true
      readonly phase?: string
      readonly label?: string
      readonly call: WorkflowCall
    }
  | { readonly t: "meta"; readonly meta: WorkflowMeta }
  | { readonly t: "budget"; readonly limits: WorkflowLimits }
  | { readonly t: "phase"; readonly title: string }
  | { readonly t: "log"; readonly text: string }
  | { readonly t: "clock"; readonly key: string; readonly value: number }
  | { readonly t: "unclock"; readonly keys: readonly string[] }
  | { readonly t: "done"; readonly result: unknown }
  | { readonly t: "failed"; readonly error: string; readonly step?: string }

export type WorkerOrder =
  | {
      readonly t: "init"
      readonly script: string
      readonly args: unknown
      readonly clock: Readonly<Record<string, number>>
      readonly limits: WorkflowLimits
    }
  | { readonly t: "fresh"; readonly key: string }
  | { readonly t: "settled"; readonly key: string; readonly value: unknown; readonly error?: string }
