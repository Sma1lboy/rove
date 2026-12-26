import type { PtyChild } from "./pty-driver.ts"

export async function settledWithin(exited: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const settled = await Promise.race([
    exited.then(
      () => true,
      () => true,
    ),
    new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), ms)
    }),
  ])
  if (timer) clearTimeout(timer)
  return settled
}

export function signalProcessGroup(
  pid: number,
  signal: NodeJS.Signals,
  fallback: () => void,
  platform: NodeJS.Platform = process.platform,
  onSignal?: (line: string) => void,
): void {
  if (platform !== "win32" && pid > 1) {
    try {
      process.kill(-pid, signal)
      onSignal?.(`sent ${signal} to process group -${pid}`)
      return
    } catch {}
  }
  try {
    fallback()
    onSignal?.(`sent ${signal} to pid ${pid} (per-process fallback)`)
  } catch {}
}

const TERMINATION_GRACE_MS = 500

export async function terminatePtyChild(
  proc: PtyChild,
  onSettled: () => void,
  onSignal?: (line: string) => void,
  afterUpdate = false,
): Promise<void> {
  if (proc.endTree) {
    onSignal?.(await proc.endTree())
    signalProcessGroup(proc.pid, "SIGKILL", () => proc.kill("SIGKILL"), process.platform, onSignal)
    await settledWithin(proc.exited, TERMINATION_GRACE_MS)
    onSettled()
    return
  }
  const signal = afterUpdate ? "SIGHUP" : "SIGTERM"
  signalProcessGroup(proc.pid, signal, () => proc.kill(signal), process.platform, onSignal)
  if (!(await settledWithin(proc.exited, afterUpdate ? 5_000 : TERMINATION_GRACE_MS))) {
    signalProcessGroup(proc.pid, "SIGKILL", () => proc.kill("SIGKILL"), process.platform, onSignal)
    await settledWithin(proc.exited, TERMINATION_GRACE_MS)
  }
  onSettled()
}
