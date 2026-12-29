import { useEffect, useMemo, useRef, useState } from "react"
import type { DiffFileRow as ChangedFile } from "rove-bridge/protocol"
import { fileShown } from "../artifacts/live-reload.ts"
import { BridgeRequestError } from "../bridge.ts"
import { useDiffBase } from "../diff/diff-base.ts"
import { type DiffGap, type OpenGaps, linesAbove, tidyRows } from "../diff/diff-tidy.ts"
import {
  changedSinceViewed,
  fileHashes,
  loadIgnoreWs,
  loadMarks,
  saveIgnoreWs,
  saveMarks,
  viewedFiles,
  withMark,
} from "../diff/diff-viewed.ts"
import { type DiffRow, fileStats, visibleIndexes } from "../diff/diff.ts"
import { hasWorkingDiff } from "../diff/file-status.ts"
import { fileByHand } from "../files/cut-short.ts"
import { useOpenedAgain } from "../files/open-again.ts"
import { t } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
import { lastReply, remember, requestRemembered } from "../lib/remembered.ts"
import { requestErrorText } from "../lib/request-error.ts"
import { isMachineAway, useMachineRetry } from "../machines/machine-away.ts"
import type { AppModel } from "../model.ts"
import { type Note, locate } from "../review/review-notes.ts"
import { foldedByDefault } from "../review/review-shape.ts"
import { useStore } from "../store.ts"
import { type Preview, toast } from "../ui.ts"
import { useChangedLines } from "./file-mode.tsx"
import { type Loaded, diffCacheId, diffParams, keepSame, load, readableSource } from "./preview-load.ts"

const NO_ROWS: DiffRow[] = []
const NO_GAPS: OpenGaps = new Map()
const DIFF_FRESH_MS = 3_000
const MAX_FOLD_MEMORY = 50
const foldMemory = new Map<string, ReadonlyMap<string, boolean>>()

function readFoldMemory(key: string): ReadonlyMap<string, boolean> {
  const hit = foldMemory.get(key)
  if (!hit) return new Map()
  foldMemory.delete(key)
  foldMemory.set(key, hit)
  return hit
}

function writeFoldMemory(key: string, next: ReadonlyMap<string, boolean>): void {
  foldMemory.delete(key)
  foldMemory.set(key, next)
  if (foldMemory.size <= MAX_FOLD_MEMORY) return
  const oldest = foldMemory.keys().next().value
  if (oldest !== undefined) foldMemory.delete(oldest)
}

export function usePreviewData(model: AppModel, view: Preview, active: boolean, reloadAt?: number | string) {
  const [ws, setWs] = useState(loadIgnoreWs)
  const [marks, setMarks] = useState(loadMarks)
  const [pickedBase, pickBase] = useDiffBase(view)
  const custom = view.scope === "task" ? pickedBase : null
  const foreign = custom !== null
  const file = view.file === true
  const [turnPick, setTurnPick] = useState<number | null>(null)
  const turn = view.scope === "turn" ? turnPick : null
  const [turnShown, setTurnShown] = useState<{ n: number; live: boolean } | null>(null)
  const params = diffParams(view, { file, ws, base: custom, turn })
  const cacheId = diffCacheId(model, view.taskId)
  const cached = { ...params, taskId: cacheId }
  const foldKey = `${view.taskId}\0${view.path}\0${view.scope}`
  const [loaded, setLoaded] = useState<Loaded | null>(() => {
    const last = lastReply<unknown>(model, "diff.file", cached)
    return last === undefined ? null : load(last, view.path, foreign)
  })
  const asked = JSON.stringify(params)
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const holds = useRef(loaded ? asked : null)
  const [away, setAway] = useState<object | null>(null)
  const stale = loaded !== null && confirmed !== asked
  const [notes, setNotes] = useState<readonly Note[]>(
    () => lastReply<{ notes: Note[] }>(model, "review.list", { taskId: view.taskId })?.notes ?? [],
  )
  const [changes, setChanges] = useState<{ base: string | null; files: ChangedFile[]; fresh?: number } | undefined>(
    () => lastReply<{ base: string | null; files: ChangedFile[] }>(model, "diff.files", { taskId: cacheId }),
  )
  const [foldChoice, setFoldChoiceState] = useState<ReadonlyMap<string, boolean>>(() => readFoldMemory(foldKey))
  const [nonce, setNonce] = useState(0)
  const prevAsked = useRef(asked)
  const prevFoldKey = useRef(foldKey)
  const reads = useRef<{ asked: string | null; last: number; shown: number }>({ asked, last: 0, shown: 0 })
  const c = model.client
  const connState = useStore(c.conn).state
  const task = useRow(model, view.taskId)
  const taskChangeKey = JSON.stringify(task?.changes ?? null)
  const turnKind = task?.rowStatus?.kind ?? "idle"
  const cueRef = useRef({
    taskId: view.taskId,
    changeKey: taskChangeKey,
    turnKind,
    reloadAt,
  })

  if (prevAsked.current !== asked) {
    prevAsked.current = asked
    const hit = lastReply<unknown>(model, "diff.file", cached)
    if (hit !== undefined) {
      holds.current = asked
      setLoaded(load(hit, view.path, foreign))
    }
  }

  if (prevFoldKey.current !== foldKey) {
    prevFoldKey.current = foldKey
    setFoldChoiceState(readFoldMemory(foldKey))
  }

  useEffect(() => {
    const prev = cueRef.current
    cueRef.current = { taskId: view.taskId, changeKey: taskChangeKey, turnKind, reloadAt }
    if (prev.taskId !== view.taskId) return
    const changed = prev.changeKey !== taskChangeKey
    const wasActive = prev.turnKind === "busy" || prev.turnKind === "running"
    const isActive = turnKind === "busy" || turnKind === "running"
    const finishedTurn = wasActive && !isActive
    const pushedReload = prev.reloadAt !== reloadAt
    if (changed || finishedTurn || pushedReload) setNonce((n) => n + 1)
  }, [view.taskId, taskChangeKey, turnKind, reloadAt])

  useMachineRetry(away, () => setNonce((n) => n + 1))

  const reload = () => {
    fileByHand(view.path)
    setNonce((n) => n + 1)
  }
  useOpenedAgain(view.taskId, view.path, loaded?.kind === "text" && loaded.error === true && reload)

  const setFoldChoice = (update: (cur: ReadonlyMap<string, boolean>) => ReadonlyMap<string, boolean>) =>
    setFoldChoiceState((cur) => {
      const next = update(cur)
      writeFoldMemory(foldKey, next)
      return next
    })

  useEffect(() => {
    const all = reads.current
    return () => {
      all.asked = null
    }
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: nonce is the reload trigger.
  useEffect(() => {
    let live = true
    const all = reads.current
    all.asked = asked
    const mine = ++all.last
    let shownVersion: string | null | undefined
    const req =
      cacheId === view.taskId
        ? requestRemembered<unknown>(
            c,
            "diff.file",
            params,
            nonce === 0 && !file ? { freshMs: DIFF_FRESH_MS } : undefined,
          )
        : c.request<unknown>("diff.file", params).then((data) => remember(c, "diff.file", cached, data))
    req
      .then((data) => {
        shownVersion = (data as { version?: string | null } | null)?.version
        return file ? readableSource(c, view, data) : data
      })
      .then(
        (data) => {
          if (all.asked !== asked || mine < all.shown) return
          all.shown = mine
          setAway(null)
          setConfirmed(asked)
          if (file) fileShown(view.taskId, view.path, shownVersion)
          holds.current = asked
          setLoaded((was) => keepSame(was, load(data, view.path, foreign)))
          setTurnShown(data && typeof data === "object" && "turn" in data ? (data.turn as typeof turnShown) : null)
        },
        (err) => {
          if (!live) return
          const machineAway = isMachineAway(err)
          setAway(machineAway ? { err } : null)
          if (machineAway && holds.current === asked) return
          setConfirmed(asked)
          if (err instanceof BridgeRequestError && err.code === "NO_CHECKPOINT") {
            setLoaded({ kind: "text", text: t("review.turnNone") })
            return
          }
          if (custom && err instanceof BridgeRequestError && err.code === "BAD_REF") {
            pickBase(null)
            toast(err.message, "error")
            return
          }
          holds.current = null
          setLoaded({ kind: "text", text: requestErrorText(err), error: true })
        },
      )
    return () => {
      live = false
    }
  }, [c, view.taskId, view.path, view.scope, ws, custom, turn, nonce, connState])

  useEffect(() => {
    let live = true
    if (connState !== "open") return setChanges(undefined)
    const req =
      cacheId === view.taskId
        ? requestRemembered<{ base: string | null; files: ChangedFile[] }>(
            c,
            "diff.files",
            { taskId: view.taskId },
            nonce === 0 ? { freshMs: DIFF_FRESH_MS } : undefined,
          )
        : c
            .request<{ base: string | null; files: ChangedFile[] }>("diff.files", { taskId: view.taskId })
            .then((r) => remember(c, "diff.files", { taskId: cacheId }, r))
    req.then(
      (r) => live && setChanges({ ...r, fresh: nonce }),
      () => {},
    )
    return () => {
      live = false
    }
  }, [c, view.taskId, cacheId, nonce, connState])

  const refreshNotes = () =>
    void requestRemembered<{ notes: Note[] }>(c, "review.list", { taskId: view.taskId }).then(
      (r) => setNotes(r.notes),
      () => {},
    )
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload with the view.
  useEffect(refreshNotes, [c, view.taskId, nonce])

  const raw = loaded?.kind === "rows" ? loaded.rows : NO_ROWS
  const [opened, setOpened] = useState<{ readonly raw: readonly DiffRow[]; readonly gaps: OpenGaps }>()
  const gaps = opened?.raw === raw ? opened.gaps : NO_GAPS
  const checkPeers = active && !file && view.scope !== "turn" && connState === "open"
  const isDiff = loaded?.kind === "rows" && loaded.diff
  const rows = useMemo(() => (isDiff ? tidyRows(raw, gaps) : raw), [raw, gaps, isDiff])
  const base = changes?.base ?? null
  const flips = view.path !== "." && view.scope === "working" && hasWorkingDiff(changes?.files ?? [], view.path)
  const changedLines = useChangedLines(c, view.taskId, view.path, file && flips && !isDiff, nonce)
  const rowIds = useMemo(() => rows.map((_, n) => `row-${n}`), [rows])
  const stats = useMemo(() => fileStats(rows), [rows])
  const hashes = useMemo(() => fileHashes(raw), [raw])
  const viewed = useMemo(() => viewedFiles(marks, view.taskId, hashes), [marks, view.taskId, hashes])
  const seenIn = view.scope === "turn" ? null : `${view.scope}|${ws ? "ws" : ""}|${custom ?? ""}`
  const changedAgain = useMemo(
    () => changedSinceViewed(marks, view.taskId, hashes, seenIn),
    [marks, view.taskId, hashes, seenIn],
  )
  const folded = useMemo(() => {
    const out = new Set<string>()
    for (const path of hashes.keys()) {
      if (foldChoice.get(path) ?? (foldedByDefault(path) || viewed.has(path))) out.add(path)
    }
    return out
  }, [hashes, viewed, foldChoice])
  const setFold = (paths: Iterable<string>, closed: boolean) =>
    setFoldChoice((cur) => {
      const next = new Map(cur)
      for (const path of paths) next.set(path, closed)
      return next
    })
  const shown = useMemo(() => visibleIndexes(rows, folded), [rows, folded])
  const unsent = useMemo(() => notes.filter((n) => n.sentAt === undefined), [notes])
  const placed = useMemo(() => unsent.map((note) => ({ note, at: locate(note, rows) })), [unsent, rows])
  const covered = useMemo(() => {
    const set = new Set<number>()
    for (const { at } of placed) if (at) for (let i = at.first; i <= at.last; i++) set.add(i)
    return set
  }, [placed])
  const endingAt = useMemo(() => {
    const byRow = new Map<number, Note[]>()
    for (const { note, at } of placed) if (at) byRow.set(at.last, [...(byRow.get(at.last) ?? []), note])
    return byRow
  }, [placed])

  const toggleFold = (path: string) => setFold([path], !folded.has(path))
  const files = useMemo(
    () => [...stats.keys()].flatMap((i) => (rows[i]?.path ? [rows[i]?.path as string] : [])),
    [stats, rows],
  )
  const allFolded = files.length > 0 && files.every((path) => folded.has(path))
  const total = useMemo(
    () =>
      [...stats.values()].reduce((sum, s) => ({ added: sum.added + s.added, removed: sum.removed + s.removed }), {
        added: 0,
        removed: 0,
      }),
    [stats],
  )
  const toggleViewed = (path: string) => {
    const next = withMark(loadMarks(), view.taskId, path, viewed.has(path) ? undefined : hashes.get(path), seenIn)
    setMarks(next)
    saveMarks(next)
    setFoldChoice((cur) => {
      const choice = new Map(cur)
      choice.delete(path)
      return choice
    })
  }
  const openGap =
    isDiff && (view.scope === "working" || view.scope === "task")
      ? async (path: string, gap: DiffGap) => {
          const read = { taskId: view.taskId, path, scope: "working", content: true }
          try {
            const got = await c.request<{ kind?: string; text?: string }>("diff.file", read)
            if (got.kind !== "code" || typeof got.text !== "string") return
            const more = linesAbove(got.text, gap)
            setOpened((was) => {
              const had = was?.raw === raw ? was.gaps : NO_GAPS
              return { raw, gaps: new Map(had).set(gap.id, [...more, ...(had.get(gap.id) ?? [])]) }
            })
          } catch (err) {
            toast(requestErrorText(err), "error")
          }
        }
      : undefined
  const toggleWs = () => {
    saveIgnoreWs(!ws)
    setWs(!ws)
  }

  return {
    ws,
    pickedBase,
    pickBase,
    file,
    turnShown,
    setTurnPick,
    loaded,
    stale,
    changes,
    nonce,
    reload,
    refreshNotes,
    rows,
    checkPeers,
    isDiff,
    base,
    flips,
    changedLines,
    rowIds,
    stats,
    viewed,
    changedAgain,
    folded,
    setFold,
    toggleFold,
    shown,
    notes,
    setNotes,
    working: turnKind === "busy" || turnKind === "running",
    placed,
    covered,
    endingAt,
    files,
    openGap,
    allFolded,
    total,
    toggleViewed,
    toggleWs,
  }
}

export type PreviewData = ReturnType<typeof usePreviewData>
