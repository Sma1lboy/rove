import { useRenderer } from "@opentui/react"
import type { FirstPrompt } from "@sma1lboy/rove-core/engine/session/first-prompt.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type RefObject, useCallback, useEffect, useRef, useState } from "react"
import type {
  CursorPos,
  TaskPty,
  TaskPtyOpts,
  TerminalRow,
  TerminalSnapshotWindow,
} from "../../../tui/panes/terminal/pty"
import type { PtyRegistry } from "../../../tui/panes/terminal/registry"
import type { RowWrapFlags } from "../../../tui/panes/terminal/terminal-wrap"
import { useDedupedState } from "../../lib/use-deduped-state"
import { useLatest } from "../../lib/use-latest"
import { terminalFrameScheduler } from "./terminal-frame-scheduler"

const NO_ROWS: readonly TerminalRow[] = []

const NO_WRAP: RowWrapFlags = []

export interface TerminalFrame {
  readonly snapshot: readonly TerminalRow[]
  readonly cursor: CursorPos | null
  readonly snapshotWindow: TerminalSnapshotWindow | null
  readonly wrapped: RowWrapFlags
}

const EMPTY_FRAME: TerminalFrame = {
  snapshot: NO_ROWS,
  cursor: null,
  snapshotWindow: null,
  wrapped: NO_WRAP,
}

export interface UseTerminalPtyOpts {
  cwd: string | null
  taskId: string | null
  machine?: string
  command: readonly string[] | undefined
  initialInput?: string
  firstMessage?: FirstPrompt
  engineBin?: string
  engineVendor?: VendorId
  defaultColors?: TaskPtyOpts["defaultColors"]
  alternateScreenStyleRewrites?: TaskPtyOpts["alternateScreenStyleRewrites"]
  resetToken?: number
  onExit?: (info?: { deadOnAttach?: boolean }) => void
  onFrame?: (frame: TerminalFrame, pty: TaskPty) => boolean
  registry: PtyRegistry
  bodyGeometry: { cols: number; rows: number } | null
  onFreshPty: () => void
}

export interface UseTerminalPtyResult {
  pty: TaskPty | null
  frameRef: RefObject<TerminalFrame>
  snapshot: readonly TerminalRow[]
  snapshotWindow: TerminalSnapshotWindow | null
  wrapped: RowWrapFlags
  cursor: CursorPos | null
  exited: boolean
  acquireError: string | null
  forceReacquire: (cwd: string, taskId: string, geometry: { cols: number; rows: number }, expected?: TaskPty) => void
}

function capturePtyFrame(pty: TaskPty): TerminalFrame {
  return {
    snapshot: pty.capture(),
    cursor: pty.captureCursor(),
    snapshotWindow: pty.captureWindow(),
    wrapped: pty.captureWrapped?.() ?? NO_WRAP,
  }
}

function buildPtyLaunchOpts(
  geometry: { cols: number; rows: number },
  latest: UseTerminalPtyOpts,
  scheduleRefresh: ReturnType<typeof terminalFrameScheduler>,
) {
  return {
    ...geometry,
    command: latest.command,
    initialInput: latest.initialInput,
    firstMessage: latest.firstMessage,
    engineBin: latest.engineBin,
    engineVendor: latest.engineVendor,
    defaultColors: latest.defaultColors,
    alternateScreenStyleRewrites: latest.alternateScreenStyleRewrites,
    scheduleRefresh,
    ...(latest.machine ? { machine: latest.machine } : {}),
  }
}

function subscribePtyEvents(
  pty: TaskPty,
  frameRef: { current: TerminalFrame },
  onFrameRef: { readonly current: UseTerminalPtyOpts["onFrame"] },
  onExitRef: { readonly current: UseTerminalPtyOpts["onExit"] },
  setSnapshot: (rows: readonly TerminalRow[]) => void,
  setCursor: (cursor: CursorPos | null) => void,
  setExited: (exited: boolean) => void,
): () => void {
  const unsubscribeExit = pty.onExit(() => {
    setExited(true)
    onExitRef.current?.({ deadOnAttach: pty.deadOnAttach === true })
  })
  const unsubscribe = pty.onData((snap, c, window, wrapped) => {
    const next: TerminalFrame = {
      snapshot: snap,
      cursor: c,
      snapshotWindow: window,
      wrapped: wrapped ?? NO_WRAP,
    }
    frameRef.current = next
    if (onFrameRef.current?.(next, pty)) return
    setSnapshot(snap)
    setCursor(c)
  })
  try {
    const next = capturePtyFrame(pty)
    frameRef.current = next
    if (!onFrameRef.current?.(next, pty)) {
      if (next.snapshot.length > 0) setSnapshot(next.snapshot)
      setCursor(next.cursor)
    }
  } catch {}
  return () => {
    unsubscribeExit()
    unsubscribe()
  }
}

function tryAcquireAndPrimePty(
  taskId: string,
  cwd: string,
  geometry: { cols: number; rows: number },
  latest: UseTerminalPtyOpts,
  scheduleRefresh: ReturnType<typeof terminalFrameScheduler>,
): { ok: true; handle: TaskPty; primed: TerminalFrame } | { ok: false; error: string } {
  let handle: TaskPty
  try {
    handle = latest.registry.acquire(taskId, cwd, buildPtyLaunchOpts(geometry, latest, scheduleRefresh))
  } catch (err) {
    return { ok: false, error: errorMessage(err) }
  }
  let primed: TerminalFrame = EMPTY_FRAME
  if (!handle.killed) {
    try {
      primed = capturePtyFrame(handle)
    } catch {
      primed = EMPTY_FRAME
    }
  }
  return { ok: true, handle, primed }
}

export function useTerminalPty(opts: UseTerminalPtyOpts): UseTerminalPtyResult {
  const scheduleRefreshRef = useLatest(terminalFrameScheduler(useRenderer()))
  const [pty, setPty] = useState<TaskPty | null>(null)
  const [acquireError, setAcquireError] = useState<string | null>(null)
  const frameRef = useRef<TerminalFrame>(EMPTY_FRAME)
  const [, setSnapshot] = useDedupedState<readonly TerminalRow[]>(NO_ROWS)
  const [, setCursor] = useDedupedState<CursorPos | null>(null)
  const [exited, setExited] = useDedupedState(false)
  const optsRef = useLatest(opts)
  const onExitRef = useLatest(opts.onExit)
  const onFrameRef = useLatest(opts.onFrame)

  const geometryReady = opts.bodyGeometry !== null
  const cwd = opts.cwd
  const taskId = opts.taskId

  const setFrameAndCommit = useCallback((next: TerminalFrame) => {
    frameRef.current = next
    setSnapshot(next.snapshot)
    setCursor(next.cursor)
  }, [])

  useEffect(() => {
    if (!cwd || !taskId || !geometryReady) {
      setPty(null)
      setFrameAndCommit(EMPTY_FRAME)
      setAcquireError(null)
      return
    }
    const latest = optsRef.current
    const geometry = latest.bodyGeometry
    if (!geometry) return
    const acquired = tryAcquireAndPrimePty(taskId, cwd, geometry, latest, scheduleRefreshRef.current)
    if (!acquired.ok) {
      setAcquireError(acquired.error)
      setPty(null)
      setFrameAndCommit(EMPTY_FRAME)
      return
    }
    setAcquireError(null)
    setFrameAndCommit(acquired.primed)
    setExited(acquired.handle.killed)
    setPty(acquired.handle)
    latest.onFreshPty()
  }, [cwd, taskId, geometryReady, setFrameAndCommit])

  useEffect(() => {
    const killed = pty ? pty.killed : false
    setExited(killed)
    if (!pty) return
    if (killed) {
      onExitRef.current?.({ deadOnAttach: pty.deadOnAttach === true })
      return
    }
    return subscribePtyEvents(pty, frameRef, onFrameRef, onExitRef, setSnapshot, setCursor, setExited)
  }, [pty])

  const forceReacquire = useCallback(
    (nextCwd: string, nextTaskId: string, geometry: { cols: number; rows: number }, expected?: TaskPty): void => {
      const latest = optsRef.current
      try {
        const launchOpts = buildPtyLaunchOpts(geometry, latest, scheduleRefreshRef.current)
        const fresh = latest.machine
          ? latest.registry.reconnect(nextTaskId, nextCwd, launchOpts)
          : expected
            ? latest.registry.resetIfCurrent(nextTaskId, expected, nextCwd, launchOpts)
            : latest.registry.reset(nextTaskId, nextCwd, launchOpts)
        if (!fresh) return
        setPty(fresh)
        setFrameAndCommit(EMPTY_FRAME)
        latest.onFreshPty()
      } catch (err) {
        setAcquireError(errorMessage(err))
        setPty(null)
        setFrameAndCommit(EMPTY_FRAME)
      }
    },
    [setFrameAndCommit],
  )

  const resetMountedRef = useRef(false)
  useEffect(() => {
    void opts.resetToken
    if (!resetMountedRef.current) {
      resetMountedRef.current = true
      return
    }
    const { cwd: nextCwd, taskId: nextTaskId, bodyGeometry: geometry } = optsRef.current
    if (nextCwd && nextTaskId && geometry) forceReacquire(nextCwd, nextTaskId, geometry)
  }, [opts.resetToken, forceReacquire])

  const current = frameRef.current
  return {
    pty,
    frameRef,
    snapshot: current.snapshot,
    snapshotWindow: current.snapshotWindow,
    wrapped: current.wrapped,
    cursor: current.cursor,
    exited,
    acquireError,
    forceReacquire,
  }
}
