import { useRenderer } from "@opentui/react"
import type { FirstPrompt } from "@sma1lboy/rove-core/engine/first-prompt.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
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

export function useTerminalPty(opts: UseTerminalPtyOpts): UseTerminalPtyResult {
  const scheduleRefreshRef = useLatest(terminalFrameScheduler(useRenderer()))
  const [pty, setPty] = useState<TaskPty | null>(null)
  const [acquireError, setAcquireError] = useState<string | null>(null)
  const frameRef = useRef<TerminalFrame>(EMPTY_FRAME)
  const [, setSnapshot] = useDedupedState<readonly TerminalRow[]>(NO_ROWS)
  const [, setCursor] = useDedupedState<CursorPos | null>(null)
  const [exited, setExited] = useDedupedState(false)

  const commandRef = useLatest(opts.command)
  const machineRef = useLatest(opts.machine)
  const initialInputRef = useLatest(opts.initialInput)
  const firstMessageRef = useLatest(opts.firstMessage)
  const engineBinRef = useLatest(opts.engineBin)
  const defaultColorsRef = useLatest(opts.defaultColors)
  const alternateScreenStyleRewritesRef = useLatest(opts.alternateScreenStyleRewrites)
  const bodyGeometryRef = useLatest(opts.bodyGeometry)
  const registryRef = useLatest(opts.registry)
  const onExitRef = useLatest(opts.onExit)
  const onFrameRef = useLatest(opts.onFrame)
  const onFreshPtyRef = useLatest(opts.onFreshPty)
  const cwdRef = useLatest(opts.cwd)
  const taskIdRef = useLatest(opts.taskId)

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
    const geometry = bodyGeometryRef.current
    if (!geometry) return
    let handle: TaskPty
    try {
      handle = registryRef.current.acquire(taskId, cwd, {
        ...geometry,
        command: commandRef.current,
        initialInput: initialInputRef.current,
        firstMessage: firstMessageRef.current,
        engineBin: engineBinRef.current,
        defaultColors: defaultColorsRef.current,
        alternateScreenStyleRewrites: alternateScreenStyleRewritesRef.current,
        scheduleRefresh: scheduleRefreshRef.current,
        ...(machineRef.current ? { machine: machineRef.current } : {}),
      })
    } catch (err) {
      const message = errorMessage(err)
      setAcquireError(message)
      setPty(null)
      setFrameAndCommit(EMPTY_FRAME)
      return
    }
    setAcquireError(null)
    let primed: TerminalFrame = EMPTY_FRAME
    if (!handle.killed) {
      try {
        primed = {
          snapshot: handle.capture(),
          cursor: handle.captureCursor(),
          snapshotWindow: handle.captureWindow(),
          wrapped: handle.captureWrapped?.() ?? NO_WRAP,
        }
      } catch {
        primed = EMPTY_FRAME
      }
    }
    setFrameAndCommit(primed)
    setExited(handle.killed)
    setPty(handle)
    onFreshPtyRef.current()
  }, [cwd, taskId, geometryReady, setFrameAndCommit])

  useEffect(() => {
    const killed = pty ? pty.killed : false
    setExited(killed)
    if (!pty) return
    if (killed) {
      onExitRef.current?.({ deadOnAttach: pty.deadOnAttach === true })
      return
    }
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
      const initial = pty.capture()
      const next: TerminalFrame = {
        snapshot: initial,
        cursor: pty.captureCursor(),
        snapshotWindow: pty.captureWindow(),
        wrapped: pty.captureWrapped?.() ?? NO_WRAP,
      }
      frameRef.current = next
      if (!onFrameRef.current?.(next, pty)) {
        if (initial.length > 0) setSnapshot(initial)
        setCursor(next.cursor)
      }
    } catch {}
    return () => {
      unsubscribeExit()
      unsubscribe()
    }
  }, [pty])

  const forceReacquire = useCallback(
    (nextCwd: string, nextTaskId: string, geometry: { cols: number; rows: number }, expected?: TaskPty): void => {
      try {
        const opts = {
          ...geometry,
          command: commandRef.current,
          initialInput: initialInputRef.current,
          firstMessage: firstMessageRef.current,
          engineBin: engineBinRef.current,
          defaultColors: defaultColorsRef.current,
          alternateScreenStyleRewrites: alternateScreenStyleRewritesRef.current,
          scheduleRefresh: scheduleRefreshRef.current,
        }
        const fresh = expected
          ? registryRef.current.resetIfCurrent(nextTaskId, expected, nextCwd, opts)
          : registryRef.current.reset(nextTaskId, nextCwd, opts)
        if (!fresh) return
        setPty(fresh)
        setFrameAndCommit(EMPTY_FRAME)
        onFreshPtyRef.current()
      } catch (err) {
        const message = errorMessage(err)
        setAcquireError(message)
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
    const nextCwd = cwdRef.current
    const nextTaskId = taskIdRef.current
    const geometry = bodyGeometryRef.current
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
