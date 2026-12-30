export type ConnState = "connecting" | "open" | "retrying"

export interface Hello {
  readonly protocol: number
  readonly roveVersion: string
  readonly host: string
  readonly name?: string
  readonly peer?: { readonly surface: "web" | "phone"; readonly local: boolean }
  readonly localProxy?: boolean
  readonly farPorts?: boolean
  readonly lan?: boolean
  readonly inputOnce?: boolean
  readonly attachments?: { readonly resume?: boolean; readonly sha256?: boolean }
  readonly relayPreviews?: boolean
  readonly relay?: string
  readonly guest?: { readonly taskId: string; readonly title: string; readonly expiresAt: string }
  readonly participant?: {
    readonly id: string
    readonly taskId: string
    readonly title: string
    readonly name: string
    readonly expiresAt: string
  }
}

export interface ConnView {
  readonly state: ConnState
  readonly hello: Hello | null
  readonly failures: number
  readonly direct?: boolean
}

export class BridgeRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly detail?: Readonly<Record<string, unknown>>,
  ) {
    super(message)
  }
}
