import type { Automation, AutomationRunStatus } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import type { ReactNode, RefObject } from "react"
import { t } from "../i18n/index.ts"
import { fill } from "../mods/pages-kit.ts"
import { RT_GROUP_COUNT, RT_LIST, RT_ROW_FAIL, RT_ROW_SUB } from "../ui/pages/routines.ts"
import { PG_GROUP_LABEL, PG_ROW_LINE, PG_ROW_WHEN, pgRowClass, pgRowNameClass } from "../ui/shell/page.ts"
import { LookDots } from "../ui/status/status-dots.tsx"
import { runErrorText } from "./routine-run-text.ts"
import { routineLook } from "./routines-data.ts"

export function RoutinesDesktopList(props: {
  listRef: RefObject<HTMLDivElement | null>
  header?: ReactNode
  sections: readonly { readonly key: string; readonly rows: readonly Automation[] }[]
  rows: readonly Automation[]
  cursor: number
  lastRunStatus: Readonly<Record<string, AutomationRunStatus>>
  lastFailure: Readonly<Record<string, { readonly at: string; readonly reason: string }>>
  repoName: (repo: string | undefined) => string
  triggerSub: (routine: Automation) => string
  timingLabel: (routine: Automation) => string
  engineShort: (routine: Automation) => string | undefined
  when: (iso: string | undefined) => string
  onPick: (index: number) => void
}) {
  return (
    <div className={RT_LIST} ref={props.listRef}>
      {props.header}
      {props.sections.map((section) =>
        section.rows.length === 0 ? null : (
          <section key={section.key}>
            <h2 className={PG_GROUP_LABEL}>
              {t(section.key)}
              <span className={RT_GROUP_COUNT}>{section.rows.length}</span>
            </h2>
            {section.rows.map((routine) => {
              const index = props.rows.indexOf(routine)
              const last = props.lastRunStatus[routine.id]
              const failure = props.lastFailure[routine.id]
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the page's keys (j/k) move the cursor
                <div
                  key={routine.id}
                  data-row={index}
                  className={pgRowClass(index === props.cursor)}
                  onClick={() => props.onPick(index)}
                >
                  <span className={PG_ROW_LINE}>
                    <span className={pgRowNameClass(!routine.enabled)}>{routine.name}</span>
                    <span className={PG_ROW_WHEN}>
                      {props.timingLabel(routine)}
                      <LookDots look={routineLook(last, routine.enabled)} />
                    </span>
                  </span>
                  <span className={RT_ROW_SUB} title={routine.schedule ?? props.triggerSub(routine)}>
                    {[props.repoName(routine.repo), props.triggerSub(routine), props.engineShort(routine)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {failure ? (
                    <span className={RT_ROW_FAIL} title={failure.reason}>
                      <span className="flex-none text-warning">
                        {fill(t("pages.routineFailedAt"), { when: props.when(failure.at) })}
                      </span>
                      <span className="min-w-0 truncate text-subtle">{runErrorText(failure.reason).summary}</span>
                    </span>
                  ) : null}
                </div>
              )
            })}
          </section>
        ),
      )}
    </div>
  )
}
