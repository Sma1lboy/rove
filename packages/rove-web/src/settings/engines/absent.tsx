import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { SETTINGS_FLASH } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { useId, useState } from "react"
import {
  EngineInstallButtons,
  EngineInstallDetails,
  EngineInstallNote,
  installSeen,
  useEngineInstall,
} from "../../engine-pick/engine-install.tsx"
import type { AppModel } from "../../model.ts"
import { EngineIcon, type EngineIconData } from "../../ui/brand/engine-icon.tsx"
import {
  ENG_ABSENT_COMMAND,
  ENG_ABSENT_HEAD,
  ENG_ABSENT_ROW,
  ENG_ACTIONS,
  ENG_ACTION_END,
  ENG_COLLAPSE_INNER,
  ENG_PHONE_ROW,
  ENG_TITLE,
  engChevronClass,
  engCollapseClass,
  engNameClass,
  engPhoneInstallClass,
} from "../../ui/pages/settings.ts"
import { ts } from "../settings-copy.ts"
import type { EngineSetting } from "../settings-engine-detail.tsx"
import { watchInstall } from "./install-page.tsx"

function AbsentRow(props: {
  engine: EngineSetting
  icon: EngineIconData | undefined
  model: AppModel
  narrow: boolean
  reload: () => unknown
}) {
  const { engine: e, model } = props
  const install = useEngineInstall(model, e.id, props.reload)
  return (
    <div className={props.narrow ? `${ENG_PHONE_ROW} flex-wrap` : ENG_ABSENT_ROW} data-engine-absent={e.id}>
      <EngineIcon icon={props.icon} seed={e.name} large />
      <span className={`${ENG_TITLE} flex-1`}>
        <span className={engNameClass(true)}>{e.name}</span>
        {e.install && !install.state ? <span className={ENG_ABSENT_COMMAND}>{e.install}</span> : null}
        <EngineInstallNote install={install} name={e.name} />
        <EngineInstallDetails install={install} />
      </span>
      {e.install ? (
        <div
          className={
            props.narrow ? engPhoneInstallClass(!!install.state?.command) : `${ENG_ACTIONS} ${ENG_ACTION_END} flex-none`
          }
        >
          <EngineInstallButtons
            model={model}
            install={install}
            name={e.name}
            {...(props.narrow ? {} : { onOpen: () => watchInstall(model, e.id, e.name) })}
          />
        </div>
      ) : null}
    </div>
  )
}

export function NotInstalled(props: {
  engines: readonly EngineSetting[]
  icons: ReadonlyMap<string, EngineIconData>
  model: AppModel
  narrow: boolean
  reload: () => unknown
}) {
  const [open, setOpen] = useState(() => props.engines.some((e) => installSeen(e.id)))
  const bodyId = useId()
  if (props.engines.length === 0) return null
  const rows = props.engines.map((e) => (
    <AbsentRow
      key={e.id}
      engine={e}
      icon={props.icons.get(e.id)}
      model={props.model}
      narrow={props.narrow}
      reload={props.reload}
    />
  ))
  return (
    <section data-setting-id="engines.absent" className={SETTINGS_FLASH}>
      <Button
        variant="row"
        className={ENG_ABSENT_HEAD}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
      >
        <Chevron right={!open} className={engChevronClass(open)} />
        {ts("engines.absentTitle", { count: props.engines.length })}
      </Button>
      <div id={bodyId} className={engCollapseClass(open)} inert={!open}>
        <div className={ENG_COLLAPSE_INNER}>{props.narrow ? <PhoneGroup>{rows}</PhoneGroup> : rows}</div>
      </div>
    </section>
  )
}
