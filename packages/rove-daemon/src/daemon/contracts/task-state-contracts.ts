export interface TaskDeletionState {
  readonly phase: "queued" | "running" | "error"
  readonly force: boolean
  readonly deleteBranch?: boolean
  readonly requestedAt: string
  readonly error?: string
}

export interface TaskScheduledStart {
  readonly at: string
  readonly prompt: string
}

export interface TaskQuotaResumeState {
  readonly resumeAt: string
  readonly requestedAt: string
  readonly tabId?: string
  readonly sendingAt?: string
}

export interface TaskWorkerReport {
  readonly branch?: string
  readonly pr?: number
  readonly summary?: string
  readonly at: string
}

export interface TaskProgress {
  readonly note: string
  readonly at: string
}
