import { logDaemonInfo } from "../infra/crash-log.ts"

export const SLOW_STEP_MS = 5000

export async function startStep<T>(
  step: () => string,
  work: () => T | Promise<T>,
  log: (message: string) => void = (message) => logDaemonInfo("start", message),
  slowMs = SLOW_STEP_MS,
): Promise<T> {
  const began = performance.now()
  const secs = () => `${((performance.now() - began) / 1000).toFixed(1)}s`
  const timer = setTimeout(() => log(`still ${step()} after ${secs()}`), slowMs)
  try {
    return await work()
  } finally {
    clearTimeout(timer)
    if (performance.now() - began >= slowMs) log(`${step()} took ${secs()}`)
  }
}
