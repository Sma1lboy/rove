import { useCallback, useEffect, useRef, useState } from "react"
import { fileByHand } from "../../files/cut-short.ts"
import { useOpenedAgain } from "../../files/open-again.ts"
import type { AppModel } from "../../model.ts"
import { type FilePartReply, type FileParts, readFileParts } from "../file-parts.ts"
import { fileShown, isGone, useReadAgain } from "../live-reload.ts"
import { readFailure } from "../read-failure.ts"

const FIRST_BYTES = 32 * 1024 * 1024
export const MOST_BYTES = 400 * 1024 * 1024

export interface DataFile {
  readonly parts: FileParts | null
  readonly progress: { readonly read: number; readonly total: number } | null
  readonly error: string | null
  readonly readMore: () => void
  readonly retry: () => void
}

export function useDataFile(model: AppModel, taskId: string, path: string, reloadAt: string): DataFile {
  const [parts, setParts] = useState<FileParts | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<DataFile["progress"]>(null)
  const [maxBytes, setMaxBytes] = useState(FIRST_BYTES)
  const [again, setAgain] = useState(0)
  const held = useRef(parts)
  held.current = parts
  const { client } = model
  const { again: reopened, failed } = useReadAgain(client)
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadAt, again and reopened are re-read triggers
  useEffect(() => {
    const stop = new AbortController()
    const source = { taskId, path }
    if (!held.current) setError(null)
    const read = async (): Promise<FileParts> => {
      const was = held.current
      if (was && (was.whole || was.bytes.length >= maxBytes)) {
        const now = await client.request<FilePartReply>("file.part", { ...source, offset: 0, length: 1 })
        if (now.version === was.version) return was
      }
      return readFileParts(client, source, {
        maxBytes,
        signal: stop.signal,
        onProgress: (at, total) => setProgress({ read: at, total }),
      })
    }
    const settle = (set: () => void) => {
      if (stop.signal.aborted) return
      setProgress(null)
      set()
    }
    read().then(
      (next) =>
        settle(() => {
          fileShown(taskId, path, next.version)
          setParts(next)
          setError(null)
        }),
      (err) =>
        settle(() => {
          failed(err)
          if (isGone(err)) fileShown(taskId, path, null)
          setError(readFailure(err))
        }),
    )
    return () => stop.abort()
  }, [client, taskId, path, reloadAt, maxBytes, again, reopened, failed])
  const retry = useCallback(() => setAgain((n) => n + 1), [])
  useOpenedAgain(taskId, path, error !== null && !parts && retry)
  return {
    parts,
    progress,
    error,
    readMore: useCallback(() => {
      fileByHand(path)
      setMaxBytes(MOST_BYTES)
      setAgain((n) => n + 1)
    }, [path]),
    retry,
  }
}
