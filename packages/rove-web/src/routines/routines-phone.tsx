import type { Automation, AutomationRunStatus } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { PhoneGroup, PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import { t } from "../i18n/index.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
import { ScriptMark } from "../ui/phone/phone-rows.tsx"
import { LookDots } from "../ui/status/status-dots.tsx"
import { runErrorText } from "./routine-run-text.ts"
import { routineLook } from "./routines-data.ts"

export function RoutinesPhoneList(props: {
  sections: readonly { readonly key: string; readonly rows: readonly Automation[] }[]
  lastRunStatus: Readonly<Record<string, AutomationRunStatus>>
  icons: ReadonlyMap<string, EngineIconData>
  line2: (routine: Automation) => string
  engine: (routine: Automation) => string | undefined
  failure: (routine: Automation) => { readonly at: string; readonly reason: string } | undefined
  when: (iso: string | undefined) => string
  onPick: (routine: Automation) => void
}) {
  return (
    <>
      {props.sections.map((section) =>
        section.rows.length === 0 ? null : (
          <PhoneGroup key={section.key} label={t(section.key)}>
            {section.rows.map((routine) => {
              const last = props.lastRunStatus[routine.id]
              const failure = props.failure(routine)
              return (
                <PhoneStatusRow
                  key={routine.id}
                  data-routine={routine.id}
                  mark={
                    routine.script ? (
                      <ScriptMark />
                    ) : (
                      <EngineIcon icon={props.icons.get(routine.vendor ?? "")} name={props.engine(routine)} />
                    )
                  }
                  title={routine.name}
                  dim={!routine.enabled}
                  line2={
                    <span className="min-w-0 truncate">
                      {failure ? (
                        <>
                          <span className="text-warning">
                            {t("pages.routineFailedAt", { when: props.when(failure.at) })}
                          </span>
                          {` · ${runErrorText(failure.reason).summary}`}
                        </>
                      ) : (
                        props.line2(routine)
                      )}
                    </span>
                  }
                  status={<LookDots look={routineLook(last, routine.enabled)} />}
                  onClick={() => props.onPick(routine)}
                />
              )
            })}
          </PhoneGroup>
        ),
      )}
    </>
  )
}
