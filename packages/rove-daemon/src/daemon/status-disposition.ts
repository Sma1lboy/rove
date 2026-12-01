export type StatusDisposition = "active" | "parked" | "terminal"

const DISPOSITIONS: Record<string, StatusDisposition> = {
  backlog: "active",
  in_progress: "active",
  in_review: "parked",
  error: "parked",
  done: "terminal",
  canceled: "terminal",
  open: "active",
  doing: "active",
  hold: "parked",
}

export function statusDisposition(status: string): StatusDisposition {
  return DISPOSITIONS[status] ?? "parked"
}
