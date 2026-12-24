import { type RefObject, useCallback, useEffect, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { useRow } from "../lib/every-row.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { isMachineAway, useMachineRetry } from "../machines/machine-away.ts"
import type { AppModel } from "../model.ts"
import { codeHost } from "../review/code-home.ts"
import { createStore, useSelector, useStore } from "../store.ts"
import { type FilePartReply, partsUnsupported } from "./file-parts.ts"

const MIN_EVERY_MS = 2_000
const BYTES_PER_MS = 50
const MS_PER_READ = 200

export const rereadEvery = (bytes: number, reads: number): number =>
  Math.max(MIN_EVERY_MS, Math.round(bytes / BYTES_PER_MS), reads * MS_PER_READ)

export function useLiveReload(
  model: AppModel,
  taskId: string,
  every: number | null,
  box: RefObject<HTMLElement | null>,
): string {
  const task = useRow(model, taskId)
  const kind = task?.rowStatus?.kind
  const working = kind === "busy" || kind === "running"
  const [beat, setBeat] = useState(0)
  useEffect(() => {
    if (every === null || !working) return
    return everyVisible(every, () => {
      if (box.current?.offsetParent !== null) setBeat((n) => n + 1)
    })
  }, [working, every, box])
  return `${JSON.stringify(task?.changes ?? null)}:${working}:${beat}`
}

const REMOTE_EVERY_MS = 10_000
const MAX_GAP_MS = 60_000
const MAX_SEEN = 200
const GONE = "gone"
export const UNSETTLED = ""

export interface SeenFile {
  readonly version: string
  readonly changes: number
  readonly at: number
}

export function seeFile(was: SeenFile | undefined, version: string, size: number, now: number): SeenFile {
  if (!was) return { version, changes: 0, at: Number.NEGATIVE_INFINITY }
  if (was.version === version) return was
  const gap = Math.min(MAX_GAP_MS, rereadEvery(size, 1))
  if (version !== GONE && was.version !== GONE && now - was.at < gap) return was
  return { version, changes: was.changes + 1, at: now }
}

const seenFiles = createStore<ReadonlyMap<string, SeenFile>>(new Map())

function put(key: string, now: SeenFile): void {
  const next = new Map(seenFiles.get())
  next.delete(key)
  next.set(key, now)
  const oldest = next.keys().next().value
  if (next.size > MAX_SEEN && oldest !== undefined) next.delete(oldest)
  seenFiles.set(next)
}

const fileKey = (taskId: string, path: string): string => `${taskId}\0${path}`

export function fileLooked(taskId: string, path: string, version: string | null, size: number): void {
  const key = fileKey(taskId, path)
  const was = seenFiles.get().get(key)
  const now = seeFile(was, version ?? GONE, size, Date.now())
  if (now !== was) put(key, now)
}

export function fileShown(taskId: string, path: string, version: string | null | undefined): void {
  const key = fileKey(taskId, path)
  const was = seenFiles.get().get(key)
  if (version === undefined && was) return
  const shown = version === undefined ? UNSETTLED : (version ?? GONE)
  if (!was) put(key, seeFile(undefined, shown, 0, 0))
  else if (was.version !== shown) put(key, { ...was, version: UNSETTLED })
}

export const isGone = (err: unknown): boolean => err instanceof BridgeRequestError && err.code === "NOT_FOUND"

export const fileChanges = (taskId: string, path: string): number =>
  seenFiles.get().get(fileKey(taskId, path))?.changes ?? 0

export function useFileChanges(model: AppModel, taskId: string, path: string, watching: boolean): number {
  const { client } = model
  const online = useStore(client.conn).state === "open"
  const row = useRow(model, taskId)
  const far = row !== undefined && (codeHost(row) !== undefined || row.repo.startsWith("ssh://"))
  const every = far ? REMOTE_EVERY_MS : MIN_EVERY_MS
  useEffect(() => {
    if (!watching || !online) return
    let live = true
    let asking = false
    const ask = () => {
      if (asking || !live) return
      asking = true
      client
        .request<FilePartReply>("file.part", { taskId, path, offset: 0, length: 1 })
        .then(
          (part) => fileLooked(taskId, path, part.version, part.size),
          (err) => {
            if (partsUnsupported(err)) stop()
            else if (isGone(err)) fileLooked(taskId, path, null, 0)
          },
        )
        .finally(() => {
          asking = false
        })
    }
    const stop = everyVisible(every, ask)
    ask()
    return () => {
      live = false
      stop()
    }
  }, [client, taskId, path, watching, online, every])
  return useSelector(seenFiles, () => fileChanges(taskId, path))
}

export function useReadAgain(client: Pick<BridgeClient, "onOpen">): {
  readonly again: number
  readonly failed: (err: unknown) => void
  readonly readAgain: () => void
} {
  const [again, setAgain] = useState(0)
  const [lost, setLost] = useState(false)
  const [away, setAway] = useState<object | null>(null)
  useMachineRetry(away, () => setAgain((n) => n + 1))
  useEffect(() => {
    if (!lost) return
    return client.onOpen(() => {
      setLost(false)
      setAgain((n) => n + 1)
    })
  }, [client, lost])
  const failed = useCallback((err: unknown) => {
    setLost(err instanceof BridgeRequestError && err.code === "NOT_CONNECTED")
    setAway(isMachineAway(err) ? { err } : null)
  }, [])
  const readAgain = useCallback(() => setAgain((n) => n + 1), [])
  return { again, failed, readAgain }
}
