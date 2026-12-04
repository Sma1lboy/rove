import { IconGripVertical } from "@tabler/icons-react"
import { useId, useRef, useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { errorText } from "./dialogs.tsx"
import { engineIconsChanged, readIconFile, useEngineIcons } from "./engine-icons.ts"
import { t } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { setPref, usePrefs } from "./prefs.ts"
import { ts } from "./settings-copy.ts"
import { EngineFacts, EngineRename, type EngineSetting, type Run, TONE, health } from "./settings-engine-detail.tsx"
import { EnginesPhone } from "./settings-engines-phone.tsx"
import { Group, Row, SectionPending, Toggle, useSectionReply } from "./settings-rows.tsx"
import { installSkill } from "./skill-status.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { EngineIcon, type EngineIconData } from "./ui/engine-icon.tsx"
import {
  ENG_ACTIONS,
  ENG_COLLAPSE_INNER,
  ENG_DEFAULT,
  ENG_DETAIL_AREA,
  ENG_FACT_TERM,
  ENG_GRIP,
  ENG_ITEM,
  ENG_LIST,
  ENG_LIST_HEAD,
  ENG_MAKE_DEFAULT,
  ENG_OPEN,
  ENG_PILL,
  ENG_ROW,
  ENG_SUB,
  ENG_SUMMARY,
  ENG_TITLE,
  ENG_UPTODATE,
  engChevronClass,
  engCollapseClass,
  engDotClass,
  engDragClass,
  engFactClass,
  engNameClass,
  engStatusClass,
} from "./ui/settings.ts"
import { SETTINGS_ACTIONS, SETTINGS_FLASH, SETTINGS_GROUP_HINT } from "./ui/settings.ts"
import { Switch } from "./ui/switch.tsx"

export function EnginesSection({ model }: { model: AppModel }) {
  const { client } = model
  const narrow = useNarrow()
  const icons = useEngineIcons(model)
  const { value, failed, reload: load } = useSectionReply<{ engines: EngineSetting[] }>(client, "engines.settings")
  const engines = value?.engines
  const [open, setOpen] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(null)
  const run: Run = (op, args = {}) =>
    void client
      .request(op, args)
      .then(() => {
        load()
        engineIconsChanged()
      })
      .catch((e) => toast(errorText(e), "error"))
  if (!engines) return <SectionPending failed={failed} onRetry={load} />
  const dropOn = (to: string) => {
    if (!drag || drag.id === to) return
    const ids = engines.map((x) => x.id)
    const next = [...ids]
    next.splice(ids.indexOf(drag.id), 1)
    next.splice(ids.indexOf(to), 0, drag.id)
    run("engine.setOrder", { ids: next })
  }
  return (
    <>
      {narrow ? (
        <EnginesPhone engines={engines} icons={icons} run={run} />
      ) : (
        <section data-setting-id="engines.list" className={SETTINGS_FLASH}>
          <p className={SETTINGS_GROUP_HINT}>{ts("engines.hint")}</p>
          <div className={ENG_LIST}>
            <div className={ENG_LIST_HEAD} aria-hidden="true">
              <span />
              <span>{ts("engines.defaultMark")}</span>
              <span>{ts("engines.available")}</span>
              <span />
              <span />
            </div>
            {engines.map((e) => (
              <EngineItem
                key={e.id}
                engine={e}
                icon={icons.get(e.id)}
                open={open === e.id}
                onToggleOpen={() => setOpen(open === e.id ? null : e.id)}
                run={run}
                dragging={drag?.id === e.id}
                dropOver={drag !== null && drag.over === e.id && drag.id !== e.id}
                onDragStart={() => setDrag({ id: e.id, over: null })}
                onDragOver={() => drag && drag.over !== e.id && setDrag({ id: drag.id, over: e.id })}
                onDrop={() => {
                  dropOn(e.id)
                  setDrag(null)
                }}
                onDragEnd={() => setDrag(null)}
              />
            ))}
          </div>
        </section>
      )}
      <Integrations engines={engines} run={run} />
      <SkillSection engines={engines} client={client} reload={load} />
      <PermissionBypass client={client} />
    </>
  )
}

function EngineItem(props: {
  engine: EngineSetting
  icon: EngineIconData | undefined
  open: boolean
  onToggleOpen: () => void
  run: Run
  dragging: boolean
  dropOver: boolean
  onDragStart: () => void
  onDragOver: () => void
  onDrop: () => void
  onDragEnd: () => void
}) {
  const { engine: e, run } = props
  const detailId = useId()
  const status = health(e)
  const missing = e.binaryFound === false
  return (
    <div
      className={`${ENG_ITEM} ${SETTINGS_FLASH} ${engDragClass(props.dragging, props.dropOver)}`}
      data-setting-id={`engines.item:${e.id}`}
      draggable
      onDragStart={(ev) => {
        ev.dataTransfer.setData("text/plain", e.id)
        props.onDragStart()
      }}
      onDragOver={(ev) => {
        ev.preventDefault()
        props.onDragOver()
      }}
      onDrop={(ev) => {
        ev.preventDefault()
        props.onDrop()
      }}
      onDragEnd={props.onDragEnd}
    >
      <div className={ENG_ROW}>
        <button
          type="button"
          className={ENG_SUMMARY}
          aria-expanded={props.open}
          aria-controls={detailId}
          onClick={props.onToggleOpen}
        >
          <span className={ENG_TITLE}>
            <span className={engNameClass(!e.enabled)}>
              {e.name}
              {e.renamedFrom ? <span className={ENG_SUB}>{e.renamedFrom}</span> : null}
              {e.custom && !e.renamedFrom ? <span className={ENG_SUB}>{ts("engines.customTag")}</span> : null}
            </span>
            <span className={engStatusClass(TONE[status.tone])}>
              <span className={engDotClass(TONE[status.tone])} aria-hidden="true" />
              {ts(status.key.slice("settings.".length))}
            </span>
          </span>
        </button>
        <div className={ENG_DEFAULT}>
          {e.isDefault ? (
            <span className={ENG_PILL}>{ts("engines.defaultMark")}</span>
          ) : e.canBeDefault && !missing ? (
            <button
              type="button"
              className={ENG_MAKE_DEFAULT}
              aria-label={t("settings.engines.default", { name: e.name })}
              onClick={() => run("engine.setDefault", { id: e.id })}
            >
              {ts("engines.makeDefault")}
            </button>
          ) : null}
        </div>
        {missing ? (
          <span />
        ) : (
          <Switch
            on={e.enabled}
            aria-label={t("settings.engines.enabled", { name: e.name })}
            onClick={() => run("engine.setEnabled", { id: e.id, enabled: !e.enabled })}
          />
        )}
        <span className={ENG_GRIP} aria-hidden="true">
          <IconGripVertical size={14} stroke={2} />
        </span>
        <Button
          variant="row"
          className={ENG_OPEN}
          aria-label={`${e.name}: ${ts("engines.details")}`}
          aria-expanded={props.open}
          aria-controls={detailId}
          onClick={props.onToggleOpen}
        >
          {ts("engines.details")}
          <Chevron right={!props.open} className={engChevronClass(props.open)} />
        </Button>
      </div>
      <div className={engCollapseClass(props.open)} inert={!props.open}>
        <div className={ENG_COLLAPSE_INNER}>
          <EngineDetail id={detailId} engine={e} icon={props.icon} run={run} />
        </div>
      </div>
    </div>
  )
}

function EngineDetail(props: { id: string; engine: EngineSetting; icon: EngineIconData | undefined; run: Run }) {
  const { engine: e, run } = props
  const [renaming, setRenaming] = useState(false)
  return (
    <div id={props.id} className={ENG_DETAIL_AREA}>
      <EngineFacts engine={e}>
        <dt className={ENG_FACT_TERM}>{ts("engines.detail.icon")}</dt>
        <dd className={engFactClass(false)}>
          <div className={ENG_ACTIONS}>
            <IconPicker id={e.id} icon={props.icon} run={run} />
          </div>
        </dd>
      </EngineFacts>
      {renaming ? (
        <EngineRename
          name={e.name}
          onCancel={() => setRenaming(false)}
          onSave={(name) => {
            run("engine.rename", { id: e.id, name })
            setRenaming(false)
          }}
        />
      ) : (
        <div className={ENG_ACTIONS}>
          <Button variant="action" onClick={() => setRenaming(true)}>
            {t("settings.engines.rename")}
          </Button>
          {e.custom || e.customized ? (
            <Button variant="action" onClick={() => run("engine.reset", { id: e.id })}>
              {e.custom ? t("settings.engines.remove") : t("settings.engines.reset")}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
}

function IconPicker(props: { id: string; icon: EngineIconData | undefined; run: Run }) {
  const input = useRef<HTMLInputElement>(null)
  const save = (image: string) => {
    props.run("engine.setIcon", { id: props.id, image })
  }
  const pick = (file: File | undefined) =>
    file &&
    void readIconFile(file)
      .then(save)
      .catch((err) => toast(errorText(err), "error"))
  return (
    <>
      {props.icon?.image ? <EngineIcon icon={props.icon} /> : null}
      <Button variant="link" onClick={() => input.current?.click()}>
        {t("settings.engines.icon")}
      </Button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(ev) => pick(ev.target.files?.[0])} />
      {props.icon?.image ? (
        <Button variant="link" onClick={() => save("")}>
          {t("settings.engines.iconReset")}
        </Button>
      ) : null}
    </>
  )
}

function Integrations({ engines, run }: { engines: readonly EngineSetting[]; run: Run }) {
  const hooked = engines.filter((e) => e.hooks !== "unsupported")
  const hookable = hooked.filter((e) => e.binaryFound !== false)
  const current = hookable.filter((e) => e.hooks === "installed").length
  const needInstall = hookable.length - current
  const onDisk = hooked.filter((e) => e.hooks !== "not-installed").length
  if (hooked.length === 0) return null
  return (
    <Group
      settingId="engines.integrations"
      title={ts("engines.integrations.title")}
      hint={ts("engines.integrations.hint")}
    >
      <Row label={ts("engines.integrations.summary", { installed: current, total: hookable.length })}>
        <div className={SETTINGS_ACTIONS}>
          {needInstall > 0 ? (
            <Button variant="filled" onClick={() => run("engines.hooks.install")}>
              {ts("engines.integrations.install", { count: needInstall })}
            </Button>
          ) : (
            <span className={ENG_UPTODATE}>{ts("engines.integrations.upToDate")}</span>
          )}
          {onDisk > 0 ? (
            <Button variant="action" onClick={() => run("engines.hooks.uninstall")}>
              {ts("engines.integrations.remove", { count: onDisk })}
            </Button>
          ) : null}
        </div>
      </Row>
    </Group>
  )
}

function SkillSection(props: { engines: readonly EngineSetting[]; client: BridgeClient; reload: () => unknown }) {
  const skillable = props.engines.filter((e) => e.skill !== "unsupported")
  const current = skillable.filter((e) => e.skill === "installed").length
  const needInstall = skillable.length - current
  const install = () => void installSkill(props.client).then(props.reload)
  return (
    <Group settingId="engines.skill" title={ts("engines.skill.title")} hint={ts("engines.skill.hint")}>
      <Row
        label={
          skillable.length > 0
            ? ts("engines.integrations.summary", { installed: current, total: skillable.length })
            : ts("engines.skill.noEngines")
        }
      >
        {needInstall > 0 ? (
          <Button variant="filled" onClick={install}>
            {ts("engines.skill.install", { count: needInstall })}
          </Button>
        ) : skillable.length > 0 ? (
          <span className={ENG_UPTODATE}>{ts("engines.integrations.upToDate")}</span>
        ) : null}
      </Row>
    </Group>
  )
}

function PermissionBypass({ client }: { client: BridgeClient }) {
  const { prefs } = usePrefs()
  return (
    <Group title={ts("engines.permissionsTitle")} hint={ts("engines.permissionBypassHint")}>
      <Toggle
        settingId="engines.permissionBypass"
        label={ts("engines.permissionBypass")}
        checked={prefs.permissionBypass}
        onChange={(next) => void setPref(client, "permissionBypass", next)}
      />
    </Group>
  )
}
