import { useEffect, useMemo, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { type Note, type NoteFate, noteFate } from "./review-notes.ts"

async function fileText(client: BridgeClient, taskId: string, path: string): Promise<string | null> {
  const res = await client
    .request<{ kind?: string; text?: string }>("diff.file", { taskId, path, scope: "working", content: true })
    .catch(() => null)
  return res?.kind === "code" && typeof res.text === "string" ? res.text : null
}

export function useNoteFates(
  client: BridgeClient,
  taskId: string,
  notes: readonly Note[],
  nonce: number,
): ReadonlyMap<string, NoteFate> {
  const [texts, setTexts] = useState<ReadonlyMap<string, string | null>>(new Map())
  const paths = JSON.stringify([...new Set(notes.flatMap((note) => (note.code ? [note.filePath] : [])))].sort())
  // biome-ignore lint/correctness/useExhaustiveDependencies: nonce is the reload trigger.
  useEffect(() => {
    let live = true
    void (async () => {
      const read = new Map<string, string | null>()
      for (const path of JSON.parse(paths) as string[]) {
        if (!live) return
        read.set(path, await fileText(client, taskId, path))
      }
      if (live) setTexts(read)
    })()
    return () => {
      live = false
    }
  }, [client, taskId, paths, nonce])
  return useMemo(
    () =>
      new Map(
        notes.map((note) => {
          const text = texts.get(note.filePath)
          return [note.id, typeof text === "string" ? noteFate(note, text) : "unknown"]
        }),
      ),
    [notes, texts],
  )
}
