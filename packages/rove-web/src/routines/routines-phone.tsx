import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import type { DotLook } from "@sma1lboy/rove-core/lib/pure/display/status-dots.ts"
import { PhoneGroup, PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import { t } from "../i18n/index.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
import { ScriptMark } from "../ui/phone/phone-rows.tsx"
import { LookDots } from "../ui/status/status-dots.tsx"
import { failureText } from "./routine-run-text.ts"
import type { RoutineFailure } from "./routines-data.ts"

export function RoutinesPhoneList(props: {
  sections: readonly { readonly key: string; readonly rows: readonly Automation[] }[]
  look: (routine: Automation) => DotLook
  icons: ReadonlyMap<string, EngineIconData>
  line2: (routine: Automation) => string
  engine: (routine: Automation) => string | undefined
  failure: (routine: Automation) => RoutineFailure | undefined
  when: (iso: string | undefined) => string
  onPick: (routine: Automation) => void
}) {
  return (
    <>
      {props.sections.map((section) =>
        section.rows.length === 0 ? null : (
          <PhoneGroup key={section.key} label={t(section.key)}>
            {section.rows.map((routine) => {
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
                          {` · ${failureText(failure)}`}
                        </>
                      ) : (
                        props.line2(routine)
                      )}
                    </span>
                  }
                  status={<LookDots look={props.look(routine)} />}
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
