const MACHINE_ANSWER_MS = 8_000
export const MACHINE_LIST_DEADLINE_MS = 3_000

export function withinDeadline<T>(
  run: (signal: AbortSignal) => Promise<T | null>,
  deadlineMs: number = MACHINE_ANSWER_MS,
): Promise<T | null> {
  const late = Promise.withResolvers<null>()
  const abort = new AbortController()
  const timer = setTimeout(() => {
    abort.abort()
    late.resolve(null)
  }, deadlineMs)
  return Promise.race([run(abort.signal).catch(() => null), late.promise]).finally(() => clearTimeout(timer))
}
