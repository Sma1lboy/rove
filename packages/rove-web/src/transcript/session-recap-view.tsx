import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { EASE_COLORS } from "@sma1lboy/rove-ui/recipes.ts"
import { useEffect, useState } from "react"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { inboxBadge } from "../inbox/inbox.ts"
import { PG_GROW, PG_LIST } from "../ui/shell/page.ts"
import { TONE } from "../ui/status/tone.ts"
import { groups, recap } from "./session-recap.ts"

function read(key: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null")
    if (Array.isArray(saved) && saved.every((item) => typeof item === "string")) return new Set<string>(saved)
  } catch {}
  return null
}

export function SessionRecap({
  scope,
  rows,
  payload,
  open,
}: {
  scope: string
  rows: TaskRow[]
  payload: TasksPayload
  open: (id: string, tab: string | null) => void
}) {
  const key = `rove.web.sessions.recap.v1:${scope}`
  const [previous, setPrevious] = useState(() => read(key))
  const [expanded, setExpanded] = useState(true)
  const { baseline, changes } = recap(payload, rows, previous)
  useEffect(() => {
    function save() {
      if (document.hidden) return
      try {
        localStorage.setItem(key, baseline)
      } catch {}
    }
    function resume() {
      if (document.hidden) return
      setPrevious(read(key))
      save()
    }
    save()
    document.addEventListener("visibilitychange", resume)
    return () => document.removeEventListener("visibilitychange", resume)
  }, [key, baseline])
  if (!changes.length) return null
  return (
    <section className={`${PG_LIST} mb-3`} aria-label={t("sessions.recap")}>
      <Button
        variant="row"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className={`flex flex-wrap items-center gap-2 rounded-item px-2 narrow:rounded-none narrow:px-4 py-2 hover:bg-hover touch:min-h-10 ${EASE_COLORS}`}
      >
        <Chevron right={!expanded} />
        <span className="font-semibold">{t("sessions.recap")}</span>
        <span className="flex flex-wrap gap-2 narrow:basis-full">
          {groups.map((group) => {
            const count = changes.filter((item) => item.group === group).length
            return count ? (
              <span
                className={`whitespace-nowrap text-meta ${group === "completed" ? TONE.success : group === "blocked" ? TONE.attention : TONE.warning}`}
                key={group}
              >
                {t(`sessions.${group}`)} {count}
              </span>
            ) : null
          })}
        </span>
      </Button>
      <Fold open={expanded}>
        <div className="max-h-60 overflow-y-auto border-b-hairline border-line pb-2 narrow:border-b-0">
          {groups.flatMap((group) =>
            changes
              .filter((item) => item.group === group)
              .map(({ task, tab, reason }) => (
                <Button
                  key={task.id}
                  variant="row"
                  onClick={() => open(task.id, tab)}
                  className={`flex w-full items-center gap-2 rounded-item px-2 narrow:rounded-none narrow:px-4 py-2 text-left hover:bg-hover touch:min-h-10 ${EASE_COLORS}`}
                >
                  <span className={PG_GROW} title={task.label}>
                    {task.label}
                  </span>
                  <span className="text-meta text-muted-foreground">
                    {reason === "turn_complete"
                      ? t("sessions.turn")
                      : reason === "done"
                        ? t("sessions.completed")
                        : t(inboxBadge(reason).stateKey)}
                  </span>
                </Button>
              )),
          )}
        </div>
      </Fold>
    </section>
  )
}
