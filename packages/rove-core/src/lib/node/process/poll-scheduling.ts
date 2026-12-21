export {
  type PollCadenceConfig,
  type PollScheduleState,
  type SpawnCaptureResult,
  applyJitter,
  computeNextAllowedAt,
  decodeCapturedChunks,
  exponentialBackoff,
  maybeStartScheduledRun,
  shouldPoll,
  spawnCapture,
} from "@sma1lboy/rove-daemon/daemon/runtime/poll-scheduling.ts"
