import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { PhoneChevron, PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { SETTINGS_FLASH } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useState } from "react"
import { EngineInstallButtons, useEngineInstall } from "../engine-pick/engine-install.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
import {
  ENG_PHONE_DEFAULT,
  ENG_PHONE_NAME,
  ENG_PHONE_OPEN,
  ENG_PHONE_ROW,
  ENG_PHONE_TRAIL,
  ENG_SHEET_FACTS,
  ENG_SUB,
  ENG_TITLE,
  engPhoneInstallClass,
} from "../ui/pages/settings.ts"
import { watchInstall } from "./engines/install-page.tsx"
import { canTakeOut } from "./engines/set-up.tsx"
import { ts } from "./settings-copy.ts"
import {
  EngineFacts,
  EngineRename,
  type EngineSetting,
  EngineStatus,
  type Run,
  installable,
} from "./settings-engine-detail.tsx"

export function EnginesPhone(props: {
  model: AppModel
  reload: () => unknown
  engines: readonly EngineSetting[]
  icons: ReadonlyMap<string, EngineIconData>
  run: Run
  setDefault: (id: string, onDone?: () => void) => Promise<unknown>
}) {
  const [open, setOpen] = useState<string | null>(null)
  const opened = props.engines.find((e) => e.id === open)
  return (
    <>
      <PhoneGroup>
        {props.engines.map((e) => (
          <EngineRow
            key={e.id}
            model={props.model}
            reload={props.reload}
            engine={e}
            icon={props.icons.get(e.id)}
            run={props.run}
            onOpen={() => setOpen(e.id)}
          />
        ))}
      </PhoneGroup>
      {opened && (
        <EngineSheet
          model={props.model}
          engine={opened}
          run={props.run}
          setDefault={props.setDefault}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}

function EngineRow(props: {
  model: AppModel
  reload: () => unknown
  engine: EngineSetting
  icon: EngineIconData | undefined
  run: Run
  onOpen: () => void
}) {
  const { engine: e, run } = props
  const install = useEngineInstall(props.model, e.id, props.reload)
  return (
    <div className={`${ENG_PHONE_ROW} flex-wrap ${SETTINGS_FLASH}`} data-setting-id={`engines.item:${e.id}`}>
      <Button variant="row" className={ENG_PHONE_OPEN} aria-haspopup="dialog" onClick={props.onOpen}>
        <EngineIcon icon={props.icon} seed={e.name} large />
        <span className={ENG_TITLE}>
          <span className={ENG_PHONE_NAME}>
            {e.name}
            {e.renamedFrom ? <span className={ENG_SUB}>{e.renamedFrom}</span> : null}
            {e.custom && !e.renamedFrom ? <span className={ENG_SUB}>{ts("engines.customTag")}</span> : null}
          </span>
          <EngineStatus engine={e} install={install}>
            {e.isDefault && <span className={ENG_PHONE_DEFAULT}>· {ts("engines.defaultMark")}</span>}
          </EngineStatus>
        </span>
      </Button>
      {e.binaryFound !== false && (
        <span className={ENG_PHONE_TRAIL}>
          <Switch
            on={e.enabled}
            aria-label={t("settings.engines.enabled", { name: e.name })}
            onFlip={(enabled) => run("engine.setEnabled", { id: e.id, enabled })}
          />
        </span>
      )}
      {installable(e) && (
        <span className={engPhoneInstallClass(!!install.state?.command)}>
          <EngineInstallButtons
            model={props.model}
            install={install}
            name={e.name}
            onOpen={() => watchInstall(props.model, e.id, e.name)}
          />
        </span>
      )}
      <PhoneChevron />
    </div>
  )
}

function EngineSheet(props: {
  model: AppModel
  engine: EngineSetting
  run: Run
  setDefault: (id: string, onDone?: () => void) => Promise<unknown>
  onClose: () => void
}) {
  const { engine: e, run } = props
  const install = useEngineInstall(props.model, e.id)
  const [renaming, setRenaming] = useState(false)
  const [renamingBusy, setRenamingBusy] = useState(false)
  const canDefault = !e.isDefault && e.canBeDefault && e.binaryFound !== false
  return (
    <Sheet label={e.name} title={e.name} onClose={props.onClose}>
      {(close) => (
        <div className={SHEET_LIST}>
          <div className={ENG_SHEET_FACTS}>
            <EngineFacts engine={e} install={install} run={run} />
          </div>
          {renaming ? (
            <div className={ENG_SHEET_FACTS}>
              <EngineRename
                name={e.name}
                busy={renamingBusy}
                onCancel={() => setRenaming(false)}
                onSave={(name) => {
                  if (renamingBusy) return
                  setRenamingBusy(true)
                  /* act-ok: 3 rename form has busy */
                  void run("engine.rename", { id: e.id, name }, () => setRenaming(false))
                    .catch(() => {})
                    .finally(() => setRenamingBusy(false))
                }}
              />
            </div>
          ) : (
            <>
              <hr className={SHEET_SEP} />
              {canDefault && (
                <SheetRow
                  onClick={() => {
                    void props.setDefault(e.id).catch(() => {})
                    close()
                  }}
                >
                  {ts("engines.makeDefault")}
                </SheetRow>
              )}
              {e.custom && <SheetRow onClick={() => setRenaming(true)}>{t("settings.engines.rename")}</SheetRow>}
              {canTakeOut(e) && (
                <SheetRow
                  onClick={() => {
                    /* act-ok: 3 taking out waits for engine reload */
                    void run("engine.takeOut", { id: e.id }).catch(() => {})
                  }}
                >
                  {ts("engines.setUp.takeOut", { name: e.name })}
                </SheetRow>
              )}
              {(e.custom || e.customized) && (
                <SheetRow
                  tone={e.custom ? "danger" : "ink"}
                  onClick={() => {
                    /* act-ok: 3 reset waits for engine reload */
                    void run("engine.reset", { id: e.id }).catch(() => {})
                    close()
                  }}
                >
                  {e.custom ? t("settings.engines.remove") : t("settings.engines.reset")}
                </SheetRow>
              )}
              <hr className={SHEET_SEP} />
              <SheetRow tone="cancel" onClick={close}>
                {t("menu.cancel")}
              </SheetRow>
            </>
          )}
        </div>
      )}
    </Sheet>
  )
}
