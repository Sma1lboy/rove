import { DndContext, useDraggable } from "@dnd-kit/core"
import { engineListed } from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { FACT_TERM, factClass } from "@sma1lboy/rove-ui/facts.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { SETTINGS_FLASH, SETTINGS_GROUP_FOOT } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { Group, Row, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useId, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { EngineInstallButtons, EngineInstallNote, useEngineInstall } from "../engine-pick/engine-install.tsx"
import { t } from "../i18n/index.ts"
import { ahead, requestRemembered, useRemembered } from "../lib/remembered.ts"
import { moveTo } from "../lib/slide-order.ts"
import type { AppModel } from "../model.ts"
import { installSkill } from "../mods/skill-status.ts"
import { engineIconsChanged, readIconFile, useEngineIcons } from "../sessions/engine-icons.ts"
import { useNarrow } from "../shell/layout.ts"
import { type MenuItem, openMenu, toast } from "../ui.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import {
  ENG_ABOVE,
  ENG_ABSENT_COMMAND,
  ENG_ABSENT_HEAD,
  ENG_ABSENT_ROW,
  ENG_ACTIONS,
  ENG_ACTION_END,
  ENG_COLLAPSE_INNER,
  ENG_DETAIL_AREA,
  ENG_FACT_PATH,
  ENG_GRIP,
  ENG_LIST,
  ENG_MAKE_DEFAULT,
  ENG_PHONE_ROW,
  ENG_PILL,
  ENG_ROW,
  ENG_SUB,
  ENG_SUMMARY,
  ENG_TITLE,
  ENG_UPTODATE,
  SETTINGS_ACTIONS,
  SETTINGS_BODY,
  engChevronClass,
  engCollapseClass,
  engDotClass,
  engItemClass,
  engNameClass,
  engStatusClass,
} from "../ui/pages/settings.ts"
import { setPref, usePrefs } from "./prefs.ts"
import { BotEndpoint } from "./settings-bot-endpoint.tsx"
import { ts, tt } from "./settings-copy.ts"
import {
  EngineFacts,
  EngineRename,
  type EngineSetting,
  type Run,
  TONE,
  health,
  installable,
} from "./settings-engine-detail.tsx"
import { useEngineDrag } from "./settings-engines-drag.ts"
import { EnginesPhone } from "./settings-engines-phone.tsx"

export function EnginesSection({ model }: { model: AppModel }) {
  const { client } = model
  const narrow = useNarrow()
  const icons = useEngineIcons(model)
  const {
    value,
    stale,
    failed,
    error,
    reload: load,
  } = useRemembered<{ engines: EngineSetting[] }>(client, "engines.settings", undefined)
  const [open, setOpen] = useState<string | null>(null)
  const isListed = (e: EngineSetting) => engineListed(e.binaryFound, e.custom || e.customized, e.isDefault)
  const engines = value?.engines.filter(isListed)
  const ids = engines?.map((e) => e.id) ?? []
  const run: Run = (op, args, onDone) =>
    client
      .request(op, args)
      .then(async () => {
        await requestRemembered(client, "engines.settings")
        load()
        engineIconsChanged()
        onDone?.()
      })
      .catch((e) => {
        toast(errorText(e), "error")
        throw e
      })
  const move = (next: readonly string[]) =>
    void ahead(
      client,
      "engines.settings",
      undefined,
      (now: { engines: EngineSetting[] }) => ({
        ...now,
        engines: [
          ...next.flatMap((id) => now.engines.find((e) => e.id === id) ?? []),
          ...now.engines.filter((e) => !next.includes(e.id)),
        ],
      }),
      () => client.request("engine.setOrder", { ids: next }),
    ).then(engineIconsChanged, (e) => toast(errorText(e), "error"))
  const drag = useEngineDrag(ids, () => setOpen(null), move)
  const setDefault = (id: string, onDone?: () => void) =>
    ahead(
      client,
      "engines.settings",
      undefined,
      (now: { engines: EngineSetting[]; defaultId?: string }) => ({
        ...now,
        defaultId: id,
        engines: now.engines.map((e) => ({ ...e, isDefault: e.id === id })),
      }),
      () => run("engine.setDefault", { id }, onDone),
    )
  const setIcon = (id: string, image: string) =>
    ahead(
      client,
      "engines.list",
      { all: true },
      (now: { engines: readonly (EngineSetting & { icon?: EngineIconData })[] }) => ({
        ...now,
        engines: now.engines.map((e) =>
          e.id === id
            ? {
                ...e,
                ...(image
                  ? { icon: { viewBox: e.icon?.viewBox ?? "0 0 14 14", paths: [], image } }
                  : { icon: undefined }),
              }
            : e,
        ),
      }),
      () => run("engine.setIcon", { id, image }),
    )
  if (!engines) return <SectionPending failed={failed} error={error} onRetry={load} />
  const moves = (id: string): MenuItem[] => {
    const at = ids.indexOf(id)
    return [
      { label: tt("menu.moveToTop"), run: () => at > 0 && move(moveTo(ids, id, 0)) },
      { label: tt("menu.moveProjectUp"), run: () => at > 0 && move(moveTo(ids, id, at - 1)) },
      { label: tt("menu.moveProjectDown"), run: () => at < ids.length - 1 && move(moveTo(ids, id, at + 1)) },
    ]
  }
  return (
    <>
      <Stale stale={stale} className={SETTINGS_BODY}>
        {narrow ? (
          <EnginesPhone model={model} engines={engines} icons={icons} run={run} setDefault={setDefault} reload={load} />
        ) : (
          <section data-setting-id="engines.list" className={SETTINGS_FLASH}>
            <DndContext {...drag.context}>
              <div className={ENG_LIST} {...drag.list}>
                {engines.map((e) => {
                  const place = drag.place(e.id)
                  return (
                    <div
                      key={e.id}
                      className={`${engItemClass(drag.active, place.lifted)} ${SETTINGS_FLASH}`}
                      data-lifted={place.lifted ? "" : undefined}
                      style={place.style}
                      data-engine={e.id}
                      data-setting-id={`engines.item:${e.id}`}
                      onContextMenu={(ev) => openMenu(ev, moves(e.id))}
                    >
                      <EngineItem
                        model={model}
                        reload={load}
                        engine={e}
                        icon={icons.get(e.id)}
                        open={open === e.id}
                        onToggleOpen={() => setOpen(open === e.id ? null : e.id)}
                        run={run}
                        setDefault={setDefault}
                        setIcon={setIcon}
                      />
                    </div>
                  )
                })}
              </div>
            </DndContext>
            <p className={SETTINGS_GROUP_FOOT}>
              {ts("engines.hint")} {ts("engines.orderHint")}
            </p>
          </section>
        )}
        <NotInstalled
          engines={value?.engines.filter((e) => !isListed(e)) ?? []}
          icons={icons}
          model={model}
          narrow={narrow}
          reload={load}
        />
        <Integrations engines={engines} run={run} />
        <SkillSection engines={engines} client={client} reload={load} />
      </Stale>
      <PermissionBypass client={client} />
      <BotEndpoint client={client} />
    </>
  )
}

function EngineItem(props: {
  model: AppModel
  reload: () => unknown
  engine: EngineSetting
  icon: EngineIconData | undefined
  open: boolean
  onToggleOpen: () => void
  run: Run
  setDefault: (id: string, onDone?: () => void) => Promise<unknown>
  setIcon: (id: string, image: string) => Promise<unknown>
}) {
  const { engine: e, run } = props
  const grip = useDraggable({ id: e.id })
  const detailId = useId()
  const status = health(e)
  const missing = e.binaryFound === false
  const install = useEngineInstall(props.model, e.id, props.reload)
  return (
    <>
      <div className={ENG_ROW} ref={grip.setNodeRef} {...grip.listeners}>
        <Button
          variant="row"
          className={ENG_SUMMARY}
          aria-expanded={props.open}
          aria-controls={detailId}
          onClick={props.onToggleOpen}
        >
          <EngineIcon icon={props.icon} seed={e.name} large />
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
            <EngineInstallNote install={install} name={e.name} />
          </span>
        </Button>
        <div className={ENG_ABOVE}>
          {e.isDefault ? (
            <span className={ENG_PILL}>{ts("engines.defaultMark")}</span>
          ) : e.canBeDefault && !missing ? (
            <button
              type="button"
              className={ENG_MAKE_DEFAULT}
              aria-label={t("settings.engines.default", { name: e.name })}
              onClick={() => void props.setDefault(e.id).catch(() => {})}
            >
              {ts("engines.makeDefault")}
            </button>
          ) : null}
        </div>
        {missing ? (
          <span className={`${ENG_ABOVE} gap-2`}>
            {installable(e) && <EngineInstallButtons model={props.model} install={install} name={e.name} />}
          </span>
        ) : (
          <span className={ENG_ABOVE}>
            <Switch
              on={e.enabled}
              aria-label={t("settings.engines.enabled", { name: e.name })}
              title={t("settings.engines.enabled", { name: e.name })}
              onFlip={(enabled) => run("engine.setEnabled", { id: e.id, enabled })}
            />
          </span>
        )}
        <Chevron right={!props.open} className={engChevronClass(props.open)} />
        <span className={ENG_GRIP} aria-hidden="true">
          <Icon name="grip-vertical" />
        </span>
      </div>
      <div className={engCollapseClass(props.open)} inert={!props.open} data-engine-detail="">
        <div className={ENG_COLLAPSE_INNER}>
          <EngineDetail id={detailId} engine={e} icon={props.icon} run={run} setIcon={props.setIcon} />
        </div>
      </div>
    </>
  )
}

function EngineDetail(props: {
  id: string
  engine: EngineSetting
  icon: EngineIconData | undefined
  run: Run
  setIcon: (id: string, image: string) => Promise<unknown>
}) {
  const { engine: e, run } = props
  const [renaming, setRenaming] = useState(false)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const press = (op: string, args: Record<string, unknown>, onDone?: () => void) => {
    const key = op === "engine.profile.remove" ? `${e.id}:${op}:${String(args.name ?? "")}` : `${e.id}:${op}`
    if (busy === key) return
    setBusy(key)
    void run(op, args, onDone)
      .catch(() => {})
      .finally(() => setBusy((now) => (now === key ? null : now)))
  }
  const profiles = e.profiles ?? []
  return (
    <div id={props.id} className={ENG_DETAIL_AREA}>
      <EngineFacts
        engine={e}
        command={
          editing ? (
            <EngineRename
              mono
              busy={busy === `${e.id}:engine.setCommand`}
              name={e.command ?? ""}
              label={ts("engines.launchCommandTitle", { name: e.name })}
              placeholder={ts("engines.commandPlaceholder")}
              onCancel={() => setEditing(false)}
              /* act-ok: 3 command form has busy */
              onSave={(command) => press("engine.setCommand", { id: e.id, command }, () => setEditing(false))}
            />
          ) : (
            <>
              <span className={ENG_FACT_PATH}>{e.command}</span>
              <Button variant="link" onClick={() => setEditing(true)}>
                {ts("engines.detail.commandEdit")}
              </Button>
            </>
          )
        }
      >
        <dt className={FACT_TERM}>{ts("engines.detail.icon")}</dt>
        <dd className={factClass(false)}>
          <div className={ENG_ACTIONS}>
            <IconPicker id={e.id} icon={props.icon} setIcon={props.setIcon} />
          </div>
        </dd>
        {e.profilable ? (
          <>
            <dt className={FACT_TERM}>{t("settings.engines.profiles")}</dt>
            <dd className={factClass(false, profiles.length === 0)}>
              {profiles.length === 0 && !adding ? <div>{t("settings.engines.profilesNone")}</div> : null}
              {profiles.map((profile) => (
                <div key={profile.name} className={ENG_ACTIONS}>
                  <span className={ENG_FACT_PATH}>{profile.name}</span>
                  <Button
                    variant="icon"
                    busy={busy === `${e.id}:engine.profile.remove:${profile.name}`}
                    title={t("settings.engines.profileRemove", { name: profile.name })}
                    aria-label={t("settings.engines.profileRemove", { name: profile.name })}
                    /* act-ok: 3 remove waits for engine reload */
                    onClick={() => press("engine.profile.remove", { name: profile.name })}
                  >
                    <Icon name="delete" />
                  </Button>
                </div>
              ))}
              {adding ? (
                <EngineRename
                  mono
                  busy={busy === `${e.id}:engine.profile.save`}
                  name=""
                  label={t("settings.engines.profileName")}
                  placeholder={t("settings.engines.profileNamePlaceholder")}
                  onCancel={() => setAdding(false)}
                  /* act-ok: 3 profile form has busy */
                  onSave={(name) => press("engine.profile.save", { id: e.id, name }, () => setAdding(false))}
                />
              ) : (
                <Button variant="link" onClick={() => setAdding(true)}>
                  {t("settings.engines.profileAdd")}
                </Button>
              )}
            </dd>
          </>
        ) : null}
      </EngineFacts>
      {renaming ? (
        <EngineRename
          name={e.name}
          busy={busy === `${e.id}:engine.rename`}
          onCancel={() => setRenaming(false)}
          /* act-ok: 3 rename form has busy */
          onSave={(name) => press("engine.rename", { id: e.id, name }, () => setRenaming(false))}
        />
      ) : e.custom || e.customized ? (
        <div className={ENG_ACTIONS}>
          {e.custom ? <Button onClick={() => setRenaming(true)}>{t("settings.engines.rename")}</Button> : null}
          <Button
            variant={e.custom ? "linkDanger" : "link"}
            className={ENG_ACTION_END}
            busy={busy === `${e.id}:engine.reset`}
            /* act-ok: 3 reset waits for engine reload */
            onClick={() => press("engine.reset", { id: e.id })}
          >
            {e.custom ? t("settings.engines.remove") : t("settings.engines.reset")}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function IconPicker(props: {
  id: string
  icon: EngineIconData | undefined
  setIcon: (id: string, image: string) => Promise<unknown>
}) {
  const input = useRef<HTMLInputElement>(null)
  const save = (image: string) => {
    void props.setIcon(props.id, image).catch(() => {})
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
    <div className={props.narrow ? ENG_PHONE_ROW : ENG_ABSENT_ROW} data-engine-absent={e.id}>
      <EngineIcon icon={props.icon} seed={e.name} large />
      <span className={ENG_TITLE}>
        <span className={engNameClass(true)}>{e.name}</span>
        {e.install && !install.state ? <span className={ENG_ABSENT_COMMAND}>{e.install}</span> : null}
        <EngineInstallNote install={install} name={e.name} />
      </span>
      {e.install ? (
        <div className={`${ENG_ACTIONS} ${ENG_ACTION_END} flex-none`}>
          <EngineInstallButtons model={model} install={install} name={e.name} />
        </div>
      ) : null}
    </div>
  )
}

function NotInstalled(props: {
  engines: readonly EngineSetting[]
  icons: ReadonlyMap<string, EngineIconData>
  model: AppModel
  narrow: boolean
  reload: () => unknown
}) {
  const [open, setOpen] = useState(false)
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

function Integrations({ engines, run }: { engines: readonly EngineSetting[]; run: Run }) {
  const [busy, setBusy] = useState<string | null>(null)
  const hooked = engines.filter((e) => e.hooks !== "unsupported")
  const hookable = hooked.filter((e) => e.binaryFound !== false)
  const current = hookable.filter((e) => e.hooks === "installed").length
  const needInstall = hookable.length - current
  const onDisk = hooked.filter((e) => e.hooks !== "not-installed").length
  const press = (op: string) => {
    if (busy) return
    setBusy(op)
    void run(op)
      .catch(() => {})
      .finally(() => setBusy((now) => (now === op ? null : now)))
  }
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
            <Button
              tone="primary"
              busy={busy === "engines.hooks.install"}
              /* act-ok: 3 install waits on the hooks reply */
              onClick={() => press("engines.hooks.install")}
            >
              {ts("engines.integrations.install", { count: needInstall })}
            </Button>
          ) : (
            <span className={ENG_UPTODATE}>{ts("engines.integrations.upToDate")}</span>
          )}
          {onDisk > 0 ? (
            /* act-ok: 3 remove waits on the hooks reply */
            <Button busy={busy === "engines.hooks.uninstall"} onClick={() => press("engines.hooks.uninstall")}>
              {ts("engines.integrations.remove", { count: onDisk })}
            </Button>
          ) : null}
        </div>
      </Row>
    </Group>
  )
}

function SkillSection(props: { engines: readonly EngineSetting[]; client: BridgeClient; reload: () => unknown }) {
  const [busy, setBusy] = useState(false)
  const skillable = props.engines.filter((e) => e.skill !== "unsupported")
  const current = skillable.filter((e) => e.skill === "installed").length
  const needInstall = skillable.length - current
  const install = () => {
    if (busy) return
    setBusy(true)
    void installSkill(props.client)
      .then(props.reload)
      .catch(() => {})
      .finally(() => setBusy(false))
  }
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
          <Button tone="primary" busy={busy} onClick={install}>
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
