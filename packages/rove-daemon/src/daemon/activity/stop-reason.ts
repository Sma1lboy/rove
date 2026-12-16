export type DaemonStopReason = "restart" | "stop" | "idle" | "socket-lost"

export interface DaemonStoppingPayload {
  readonly reason?: DaemonStopReason
  readonly roveVersion?: string
}

export function parseDaemonStopReason(value: unknown): DaemonStopReason | undefined {
  return value === "restart" || value === "stop" || value === "idle" || value === "socket-lost" ? value : undefined
}
