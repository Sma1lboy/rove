const KITTY_KEYBOARD = {} as const

export function hostTargetFps(): number {
  return 60
}

export function hostRenderOptions(onDestroy?: () => void): Record<string, unknown> {
  const base = {
    backgroundColor: "transparent",
    externalOutputMode: "passthrough",
    exitOnCtrlC: false,
    screenMode: "alternate-screen",
    useKittyKeyboard: KITTY_KEYBOARD,
    targetFps: hostTargetFps(),
  }
  return onDestroy ? { ...base, onDestroy } : base
}

export function inlineRenderOptions(heightRows: number, onDestroy?: () => void): Record<string, unknown> {
  const base = {
    backgroundColor: "transparent",
    exitOnCtrlC: false,
    screenMode: "split-footer",
    footerHeight: heightRows,
    useKittyKeyboard: KITTY_KEYBOARD,
  }
  return onDestroy ? { ...base, onDestroy } : base
}

export function installExitRestoreBackstop(renderer: { destroy(): void }): void {
  process.on("exit", () => renderer.destroy())
}

const BRACKETED_PASTE_ON = "\x1b[?2004h"
const BRACKETED_PASTE_OFF = "\x1b[?2004l"

export function installBracketedPasteMode(stdout: NodeJS.WriteStream = process.stdout): () => void {
  if (!stdout.isTTY) return () => {}
  const write = (seq: string): void => {
    try {
      stdout.write(seq)
    } catch {}
  }
  write(BRACKETED_PASTE_ON)
  let restored = false
  const restore = (): void => {
    if (restored) return
    restored = true
    write(BRACKETED_PASTE_OFF)
  }
  process.on("exit", restore)
  return restore
}

const exitCriticalWork = new Set<Promise<unknown>>()

export function holdExitFor<T>(work: Promise<T>): Promise<T> {
  exitCriticalWork.add(work)
  const forget = (): void => {
    exitCriticalWork.delete(work)
  }
  work.then(forget, forget)
  return work
}

export async function whenExitReady(): Promise<void> {
  while (exitCriticalWork.size > 0) await Promise.allSettled([...exitCriticalWork])
}

export function installPaneExitBackstop(opts: { ceilingMs?: number; exit?: (code: number) => void } = {}): void {
  const ceilingMs = opts.ceilingMs ?? 5000
  const exit = opts.exit ?? ((code: number) => process.exit(code))
  let exitScheduled = false
  let exited = false
  const exitOnce = (): void => {
    if (exited) return
    exited = true
    exit(0)
  }
  const scheduleExit = () => {
    if (exitScheduled) return
    exitScheduled = true
    const ceiling = setTimeout(() => {
      console.error(
        `[rove] exit backstop: ${exitCriticalWork.size} task(s) still in flight after ${ceilingMs}ms — exiting anyway`,
      )
      exitOnce()
    }, ceilingMs)
    ceiling.unref?.()
    void whenExitReady().then(() => {
      clearTimeout(ceiling)
      exitOnce()
    })
  }
  for (const signal of ["SIGHUP", "SIGTERM", "SIGINT"] as const) {
    process.on(signal, scheduleExit)
  }
}

export function installOrphanExitWatchdog(intervalMs = 5000): () => void {
  const timer = setInterval(() => {
    if (process.ppid === 1) process.exit(0)
  }, intervalMs)
  timer.unref?.()
  return () => clearInterval(timer)
}
