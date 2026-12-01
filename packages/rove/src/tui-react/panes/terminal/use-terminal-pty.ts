import { useRenderer } from "@opentui/react"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import { useCallback, useEffect, useRef, useState } from "react"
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

export interface UseTerminalPtyOpts {
  cwd: string | null
  taskId: string | null
  machine?: string
  command: readonly string[] | undefined
  initialInput?: string
  firstMessage?: string
  engineBin?: string
  defaultColors?: TaskPtyOpts["defaultColors"]
  alternateScreenStyleRewrites?: TaskPtyOpts["alternateScreenStyleRewrites"]
  resetToken?: number
  onExit?: (info?: { deadOnAttach?: boolean }) => void
  registry: PtyRegistry
  bodyGeometry: { cols: number; rows: number } | null
  onFreshPty: () => void
}

export interface UseTerminalPtyResult {
  pty: TaskPty | null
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
  const [snapshot, setSnapshot] = useDedupedState<readonly TerminalRow[]>(NO_ROWS)
  const snapshotWindowRef = useRef<TerminalSnapshotWindow | null>(null)
  const wrappedRef = useRef<RowWrapFlags>(NO_WRAP)
  const [cursor, setCursor] = useDedupedState<CursorPos | null>(null)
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
  const onFreshPtyRef = useLatest(opts.onFreshPty)
  const cwdRef = useLatest(opts.cwd)
  const taskIdRef = useLatest(opts.taskId)

  const geometryReady = opts.bodyGeometry !== null
  const cwd = opts.cwd
  const taskId = opts.taskId

  useEffect(() => {
    if (!cwd || !taskId || !geometryReady) {
      setPty(null)
      setSnapshot(NO_ROWS)
      snapshotWindowRef.current = null
      wrappedRef.current = NO_WRAP
      setCursor(null)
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
      setSnapshot(NO_ROWS)
      snapshotWindowRef.current = null
      wrappedRef.current = NO_WRAP
      setCursor(null)
      return
    }
    setAcquireError(null)
    let primed: readonly TerminalRow[] = NO_ROWS
    let primedCursor: CursorPos | null = null
    snapshotWindowRef.current = null
    wrappedRef.current = NO_WRAP
    if (!handle.killed) {
      try {
        primed = handle.capture()
        primedCursor = handle.captureCursor()
        snapshotWindowRef.current = handle.captureWindow()
        wrappedRef.current = handle.captureWrapped?.() ?? NO_WRAP
      } catch {
        primed = NO_ROWS
        primedCursor = null
        snapshotWindowRef.current = null
        wrappedRef.current = NO_WRAP
      }
    }
    setSnapshot(primed)
    setCursor(primedCursor)
    setExited(handle.killed)
    setPty(handle)
    onFreshPtyRef.current()
  }, [cwd, taskId, geometryReady])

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
      snapshotWindowRef.current = window
      wrappedRef.current = wrapped ?? NO_WRAP
      setSnapshot(snap)
      setCursor(c)
    })
    try {
      const initial = pty.capture()
      snapshotWindowRef.current = pty.captureWindow()
      wrappedRef.current = pty.captureWrapped?.() ?? NO_WRAP
      if (initial.length > 0) setSnapshot(initial)
      setCursor(pty.captureCursor())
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
        setSnapshot(NO_ROWS)
        snapshotWindowRef.current = null
        wrappedRef.current = NO_WRAP
        setCursor(null)
        onFreshPtyRef.current()
      } catch (err) {
        const message = errorMessage(err)
        setAcquireError(message)
        setPty(null)
        setSnapshot(NO_ROWS)
        snapshotWindowRef.current = null
        wrappedRef.current = NO_WRAP
        setCursor(null)
      }
    },
    [],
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

  return {
    pty,
    snapshot,
    snapshotWindow: snapshotWindowRef.current,
    wrapped: wrappedRef.current,
    cursor,
    exited,
    acquireError,
    forceReacquire,
  }
}
