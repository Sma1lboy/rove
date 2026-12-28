import { useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import { useStore } from "../store.ts"
import { SPACE_UNSAVED } from "../ui/pages/spaces.ts"
import type { KeptWrites } from "./kept-writes.ts"

const QUIET_MS = 2_000

export function UnsavedLine({ kept }: { kept: KeptWrites }) {
  const { count, error } = useStore(kept.unsaved)
  const [late, setLate] = useState(false)
  const waiting = count > 0
  useEffect(() => {
    if (!waiting) return setLate(false)
    const timer = window.setTimeout(() => setLate(true), QUIET_MS)
    return () => window.clearTimeout(timer)
  }, [waiting])
  if (!waiting || !(late || error)) return null
  const why = error ? (error === "SPACE_FULL" ? "full" : "refused") : kept.atRisk ? "onlyHere" : "waiting"
  return (
    <p aria-live="polite" data-space-unsaved={why} className={SPACE_UNSAVED}>
      {t(`spaces.unsaved.${why}`, { n: count })}
    </p>
  )
}
