import { useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import { weekdayDayClock } from "../lib/when.ts"
import { errorMessage, fill, projectLabel } from "../mods/pages-kit.ts"
import { toast } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { RT_GROUP, RT_ROW_LINE, RT_ROW_SUB, RT_WHEN, rtNameClass, rtRowClass } from "../ui/routines.ts"
import { staleClass } from "../ui/stale.tsx"
import { KICKER } from "../ui/text.ts"
import { formatStartsAt } from "./schedule-start.ts"

interface PendingStart {
  readonly id: string
  readonly at: string
  readonly title: string
  readonly repo: string
  readonly error?: string
  readonly launch?: true
}

export function PendingStarts(props: { client: BridgeClient; tick: number; reload: () => void }) {
  const c = props.client
  const [starts, setStarts] = useState<readonly PendingStart[]>(
    () => lastReply<{ starts: PendingStart[] }>(c, "pendingStart.list")?.starts ?? [],
  )
  const [stale, setStale] = useState(() => lastReply(c, "pendingStart.list") !== undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick is a trigger the body doesn't read
  useEffect(() => {
    let live = true
    requestRemembered<{ starts: PendingStart[] }>(c, "pendingStart.list")
      .then((res) => {
        if (!live) return
        setStarts(res.starts)
        setStale(false)
      })
      .catch(() => live && setStale(false))
    return () => {
      live = false
    }
  }, [c, props.tick])

  const later = starts.filter((s) => !s.launch)
  if (later.length === 0) return null
  const repos = later.map((s) => s.repo)
  const cancel = async (start: PendingStart) => {
    try {
      await c.request("pendingStart.cancel", { id: start.id })
      setStarts((prev) => prev.filter((s) => s.id !== start.id))
      props.reload()
    } catch (err) {
      toast(fill(t("pages.laterCancelFailed"), { error: errorMessage(err) }), "error")
    }
  }
  return (
    <section data-field="later" className={`mt-2.5 ${staleClass(stale)}`} aria-busy={stale || undefined}>
      <h2 className={`${KICKER} ${RT_GROUP} text-muted-foreground`}>{t("pages.laterStarts")}</h2>
      {later.map((start) => (
        <div key={start.id} className={rtRowClass(false)}>
          <span className={RT_ROW_LINE}>
            <span className={rtNameClass(false)}>{start.title}</span>
            <span className={`mono text-muted-foreground ${RT_WHEN}`} title={weekdayDayClock(start.at)}>
              {formatStartsAt(new Date(start.at))}
            </span>
            <Button className="font-sans" hit="tight" onClick={() => void cancel(start)}>
              {t("pages.laterCancel")}
            </Button>
          </span>
          <span className={`mono text-muted-foreground ${RT_ROW_SUB}`}>{projectLabel(start.repo, repos)}</span>
          {start.error && (
            <span className={`mono text-warning ${RT_ROW_SUB}`} title={start.error}>
              {fill(t("pages.laterFailed"), { error: start.error })}
            </span>
          )}
        </div>
      ))}
    </section>
  )
}
