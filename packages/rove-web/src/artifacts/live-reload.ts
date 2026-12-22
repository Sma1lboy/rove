import { type RefObject, useEffect, useState } from "react"
import { useRow } from "../lib/every-row.ts"
import { everyVisible } from "../lib/every-visible.ts"
import type { AppModel } from "../model.ts"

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
