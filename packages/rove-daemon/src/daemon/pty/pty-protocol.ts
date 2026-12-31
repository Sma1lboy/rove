export interface PtySessionExit {
  readonly code: number | null
  readonly signal: string | null
  readonly at: string
}

export interface PtyDataEventPayload {
  readonly key: string
  readonly data: string
  readonly offset?: number
}

export interface PtySizeEventPayload {
  readonly key: string
  readonly cols: number
  readonly rows: number
}

export interface PtyExitEventPayload {
  readonly key: string
  readonly pid?: number | null
  readonly code?: number | null
  readonly signal?: string | null
  readonly at?: string
}

export interface PtyOpenResult {
  readonly replay: string
  readonly alive: boolean
  readonly pid?: number | null
  readonly created?: boolean
  readonly respawned?: boolean
  readonly offset?: number
  readonly sinceValid?: boolean
  readonly cols?: number
  readonly rows?: number
}

export type PtyCheckedOpenResult = { kind: "changed" } | { kind: "opened"; open: PtyOpenResult }

export interface PtyPeekResult {
  readonly cols?: number
  readonly rows?: number
  readonly exists: boolean
  readonly alive: boolean
  readonly pid: number | null
  readonly offset: number
  readonly data: string
  readonly sinceValid: boolean
  readonly launchedAt?: number
  readonly inputAt?: number
  readonly handAt?: number
  readonly exit?: PtySessionExit | null
}
