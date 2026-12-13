import { IconArrowBackUp } from "@tabler/icons-react"
import { useEffect } from "react"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { actionDrafts, actionKey, finishAction, newSession, openNewSessionFrom, sourceId } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { RAIL_NAV, RAIL_NAV_ICON, railNavRowClass } from "./ui/page.ts"

export function ResumeActions({ model }: { model: AppModel }) {
  const drafts = useStore(actionDrafts)
  const active = useStore(newSession)
  const payload = useStore(model.tasks)
  const remote = useStore(model.remote)
  useEffect(() => {
    if (!payload || model.client.conn.get().state !== "open") return
    for (const seed of drafts) {
      const id = sourceId(seed)
      if (!payload.tasks.some((t) => t.id === id) && !remote.some((t) => t.id === id)) finishAction(seed)
    }
  }, [drafts, payload, remote, model])
  if (!drafts.length) return null
  return (
    <div className={`${RAIL_NAV} max-h-36 shrink-0 overflow-y-auto empty:hidden`}>
      {drafts.map((seed) => {
        if (seed === active) return null
        const id = sourceId(seed)
        const task = payload?.tasks.find((t) => t.id === id) ?? remote.find((t) => t.id === id)
        if (!task) return null
        const label = t(
          seed.handoff
            ? "taskops.resumeHandoff"
            : seed.forkOf
              ? "taskops.resumeFork"
              : seed.retryOf
                ? "taskops.resumeRetry"
                : "taskops.resumeRun",
        )
        const name = task.label || task.title
        return (
          <Button
            key={actionKey(seed)}
            variant="row"
            className={`rail-nav-row ${railNavRowClass(false)} w-full shrink-0`}
            title={`${label} · ${name}`}
            onClick={() => openNewSessionFrom(seed)}
          >
            <IconArrowBackUp className={`${RAIL_NAV_ICON} text-primary`} aria-hidden="true" />
            <span className="shrink-0 font-sans text-title text-primary">{label}</span>
            <span className="ml-1.5 min-w-0 truncate font-sans text-meta">{name}</span>
          </Button>
        )
      })}
    </div>
  )
}
