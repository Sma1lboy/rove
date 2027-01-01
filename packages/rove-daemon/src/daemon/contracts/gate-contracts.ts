export const GATE_QUESTION_MAX = 500
export const GATE_CONTEXT_MAX = 4000
export const GATE_OPTIONS_MAX = 6
export const GATE_FORWARD_MAX = 20_000
export const GATE_FORWARD_SEND = "send"
export const GATE_REVIEW_MAX = 400
export const GATE_UNDO_MS = 8000

export type GateLook = Readonly<Record<string, unknown>>
export const GATE_LOOK_MAX = 2000

export type GateStatus = "open" | "answered" | "withdrawn"

export type GateAnswerSurface = "tui" | "bridge" | "weixin" | "cli"

export interface GateOption {
  readonly key: string
  readonly label: string
  readonly detail?: string
}

export interface GateAnswer {
  readonly option?: string
  readonly text?: string
  readonly look?: GateLook
  readonly by: GateAnswerSurface
  readonly at: string
}

export const GATE_PRESS_RUN = "run"
export interface GatePress {
  readonly space: string
  readonly run: string
}

export interface GateWorkflow {
  readonly run: string
  readonly step: string
}

export interface Gate {
  readonly inboxRead?: boolean
  readonly id: string
  readonly taskId: string
  readonly tabId: string | null
  readonly deliveryId?: string
  readonly question: string
  readonly options: readonly GateOption[]
  readonly recommended?: string
  readonly context?: string
  readonly forward?: string
  readonly press?: GatePress
  readonly group?: string
  readonly header?: string
  readonly workflow?: GateWorkflow
  readonly look?: GateLook
  readonly replaces?: string
  readonly approval?: true
  readonly status: GateStatus
  readonly skipped?: string
  readonly answer?: GateAnswer
  readonly handoff?: "delivered" | "undelivered"
  readonly sending?: boolean
  readonly unsure?: boolean
  readonly wait?: GateWait
  readonly createdAt: string
}

export type GateWaitReason = "busy" | "draft" | "menu" | "closed" | "stopped" | "archived" | "failed"

export interface GateWait {
  readonly reason: GateWaitReason
  readonly detail?: string
}

export const gateWaitRetries = (wait: GateWait | undefined): boolean =>
  wait?.reason === "busy" || wait?.reason === "draft" || wait?.reason === "menu"

export interface GateInboxDetail {
  readonly id: string
  readonly group?: string
  readonly question: string
  readonly options: readonly GateOption[]
  readonly recommended?: string
  readonly context?: string
  readonly undelivered?: boolean
  readonly unsure?: boolean
  readonly sending?: boolean
  readonly wait?: GateWait
  readonly held?: boolean
}

export interface GatesPayload {
  readonly gates: Gate[]
}

export const gateIsHeld = (gate: Pick<Gate, "forward" | "press" | "approval">): boolean =>
  gate.forward !== undefined || gate.press !== undefined || gate.approval === true

export function gateInboxKey(gateId: string): string {
  return `\u0000gate\u0000${gateId}`
}
