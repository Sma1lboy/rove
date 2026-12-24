export class CheckpointError extends Error {
  constructor(
    readonly code:
      | "CHECKPOINT_NOT_FOUND"
      | "CHECKPOINT_FAILED"
      | "CHECKPOINT_REFUSED"
      | "CHECKPOINT_UNREACHABLE"
      | "PLAN_CHANGED",
    reason: string,
  ) {
    super(`${code}: ${reason}`)
    this.name = "CheckpointError"
  }
}
