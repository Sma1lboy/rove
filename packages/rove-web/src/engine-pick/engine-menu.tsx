import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import type { Option } from "@sma1lboy/rove-ui/option-list.tsx"
import { CLIP, DIM, RULE, rowClass } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { type KeyboardEvent, type ReactNode, useId, useState } from "react"
import { t } from "../i18n/index.ts"
import { ChoiceMenu, SearchList } from "../new-session/new-session-menus.tsx"
import { useNarrow } from "../shell/layout.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import { ENGINE_MENU, ENGINE_MENU_IN_DIALOG, MENU_NOTE, SUBMENU_DIM } from "../ui/chat/composer.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { useListedModels } from "./ask-models.ts"
import { type EnginePins, type EngineSet, type EngineSets, type PanelEngine, modelLabel } from "./engine-set.ts"

const LISTED = 8

export interface EngineChipCompare {
  readonly on: boolean
  readonly ids: readonly string[]
  toggle(id: string): void
  readonly offered: boolean
  set(on: boolean): void
}

export interface EngineAbsent {
  readonly engines: readonly PanelEngine[]
  readonly onPick: (id: string) => void
}

interface View {
  readonly engine: string
  readonly part: "engine" | "model" | "effort"
}

export function MenuRow(props: { field: string; title: ReactNode; value?: string; onOpen: () => void }) {
  return (
    <Button
      variant="row"
      data-field={props.field}
      className={`${rowClass({ cursor: false })} flex-none hover:bg-hover`}
      onClick={props.onOpen}
    >
      <span className="flex-none">{props.title}</span>
      <span className={`${SUBMENU_DIM} min-w-0 text-muted-foreground ${props.value ? "" : "self-center"}`}>
        {props.value && <span className={CLIP}>{props.value}</span>}
        <Chevron right />
      </span>
    </Button>
  )
}

function ModelMenu(props: {
  engine: PanelEngine
  value: string
  defaultNote?: string
  onBack: () => void
  onPick: (model: string) => void
}) {
  const { value } = props
  const { engine, asking } = useListedModels(props.engine)
  const narrow = useNarrow()
  const models = (engine.models ?? []).map((m) => ({ id: m.id, label: modelLabel(engine, m.id) }))
  const [typing, setTyping] = useState(models.length === 0)
  const [query, setQuery] = useState("")
  const heading = t("enginePick.model")
  const known: Option[] = [
    ...(engine.needsModel ? [] : [{ id: "", label: t("enginePick.default"), detail: props.defaultNote }]),
    ...(value && !models.some((m) => m.id === value) ? [{ id: value, label: modelLabel(engine, value) }] : []),
    ...models,
  ]
  if (!typing && models.length <= LISTED)
    return (
      <ChoiceMenu
        heading={heading}
        options={known}
        value={value}
        onBack={props.onBack}
        onPick={props.onPick}
        footer={
          <>
            <div className={RULE} />
            <Button
              variant="row"
              data-field="model-type"
              className={`${rowClass({ cursor: false })} flex-none hover:bg-hover`}
              onClick={() => setTyping(true)}
            >
              {t("enginePick.other")}
            </Button>
          </>
        }
      />
    )
  const typed = query.trim()
  const words = typed.toLowerCase()
  const rows = known
    .filter((m) => !words || `${m.id}\n${m.label}`.toLowerCase().includes(words))
    .map((m) => ({ key: m.id, text: m.label, detail: m.detail, checked: m.id === value }))
  return (
    <SearchList
      back={{ label: heading, onClick: props.onBack }}
      placeholder={t(models.length > 0 ? "enginePick.search" : "enginePick.type")}
      empty={t("enginePick.needsModel")}
      rows={rows}
      more={
        typed && !known.some((m) => m.id === typed) ? [{ key: typed, text: t("enginePick.use", { model: typed }) }] : []
      }
      query={query}
      onQuery={setQuery}
      autoFocus={!narrow || models.length <= LISTED}
      onPick={props.onPick}
      footer={asking && <Pending rows={3} />}
    />
  )
}

function SettingRows(props: {
  engine: PanelEngine
  set: EngineSet
  defaultNote?: string
  modelOnly?: boolean
  onOpen: (part: "model" | "effort") => void
}) {
  const { engine, set } = props
  if (engine.bare) return null
  if (engine.why) return <p className={`${MENU_NOTE} m-0`}>{engine.why}</p>
  const plain = t("enginePick.default")
  const unset = engine.needsModel ? t("enginePick.choose") : [plain, props.defaultNote].filter(Boolean).join(" · ")
  const model = set.model ? modelLabel(engine, set.model) : unset
  return (
    <>
      {engine.acceptsModel !== false && (
        <MenuRow field="model" title={t("enginePick.model")} value={model} onOpen={() => props.onOpen("model")} />
      )}
      {!props.modelOnly && !!engine.effortLevels?.length && (
        <MenuRow
          field="effort"
          title={t("enginePick.effort")}
          value={set.effort || plain}
          onOpen={() => props.onOpen("effort")}
        />
      )}
    </>
  )
}

const hasSettings = (engine: PanelEngine): boolean =>
  !engine.bare && (!!engine.why || engine.acceptsModel !== false || !!engine.effortLevels?.length)

export function EngineMenu(props: {
  engines: readonly PanelEngine[]
  sets: EngineSets
  running?: { readonly engine: string; readonly pick: (pins: EnginePins) => void }
  onEngine: (id: string) => void
  onDone: () => void
  compare?: EngineChipCompare
  defaultNote?: string
  modelOnly?: boolean
  inDialog?: boolean
  more?: ReactNode
  foot?: ReactNode
  absent?: EngineAbsent
}) {
  const { engines, sets, compare, absent } = props
  const label = useId()
  const [view, setView] = useState<View | null>(null)
  const [listing, setListing] = useState(false)
  const several = compare?.on === true
  const shown = engines.filter(
    (e) => (several ? compare.ids.includes(e.id) : e.id === sets.set.engine) && hasSettings(e),
  )
  const at = view && engines.find((e) => e.id === view.engine)
  const running = at?.id === props.running?.engine ? props.running : undefined
  const up = () => {
    setListing(false)
    setView(several && view && view.part !== "engine" ? { ...view, part: "engine" } : null)
  }

  const menu = () => {
    if (listing && absent)
      return (
        <ChoiceMenu
          key="absent"
          heading={t("enginePick.absent")}
          options={absent.engines.map((e) => ({
            id: e.id,
            label: e.name,
            mark: <EngineIcon icon={e.icon} seed={e.name} />,
          }))}
          value=""
          onBack={up}
          onPick={(id) => {
            absent.onPick(id)
            props.onDone()
          }}
        />
      )
    if (at && view.part === "model")
      return (
        <ModelMenu
          key="model"
          engine={at}
          value={sets.of(at.id).model}
          defaultNote={several ? undefined : props.defaultNote}
          onBack={up}
          onPick={(model) => {
            if (!running) sets.change({ ...sets.of(at.id), model })
            else if (model !== sets.of(at.id).model) running.pick({ model })
            if (running) props.onDone()
            else up()
          }}
        />
      )
    if (at && view.part === "effort")
      return (
        <ChoiceMenu
          key="effort"
          heading={t("enginePick.effort")}
          options={["", ...(at.effortLevels ?? [])].map((id) => ({ id, label: id || t("enginePick.default") }))}
          value={sets.of(at.id).effort}
          onBack={up}
          onPick={(effort) => {
            if (!running) sets.change({ ...sets.of(at.id), effort })
            else if (effort !== sets.of(at.id).effort) running.pick({ effort })
            up()
          }}
        />
      )
    if (at)
      return (
        <ChoiceMenu
          key="one"
          heading={at.name}
          options={[]}
          value=""
          onBack={up}
          onPick={() => {}}
          footer={<SettingRows engine={at} set={sets.of(at.id)} onOpen={(part) => setView({ engine: at.id, part })} />}
        />
      )
    return (
      <ChoiceMenu
        key="engine"
        heading={t("enginePick.engine")}
        options={engines.map((e) => ({
          id: e.id,
          label: e.name,
          mark: e.bare ? undefined : <EngineIcon icon={e.icon} seed={e.name} />,
          dim: e.ready === false,
          disabled: e.gone,
          note: e.note,
          pinned: e.bare,
        }))}
        value={sets.set.engine}
        {...(several ? { values: compare.ids } : {})}
        onPick={(id) => {
          if (several) compare.toggle(id)
          else if (id === sets.set.engine) props.onDone()
          else props.onEngine(id)
        }}
        footer={
          <>
            {shown.length > 0 && <div className={RULE} />}
            {several
              ? shown.map((e) => {
                  const { model, effort } = sets.of(e.id)
                  return (
                    <MenuRow
                      key={e.id}
                      field={`compare-${e.id}`}
                      title={e.name}
                      value={
                        [model && modelLabel(e, model), effort].filter(Boolean).join(" · ") || t("enginePick.default")
                      }
                      onOpen={() => setView({ engine: e.id, part: "engine" })}
                    />
                  )
                })
              : shown.map((e) => (
                  <SettingRows
                    key={e.id}
                    engine={e}
                    set={sets.of(e.id)}
                    defaultNote={props.defaultNote}
                    modelOnly={props.modelOnly}
                    onOpen={(part) => setView({ engine: e.id, part })}
                  />
                ))}
            {props.more && (
              <>
                <div className={RULE} />
                {props.more}
              </>
            )}
            {!!absent?.engines.length && (
              <>
                <div className={RULE} />
                <MenuRow
                  field="engines-absent"
                  title={<span className="font-normal text-muted-foreground">{t("enginePick.absent")}</span>}
                  value={String(absent.engines.length)}
                  onOpen={() => setListing(true)}
                />
              </>
            )}
            {compare?.offered && engines.length > 1 && (
              <>
                <div className={RULE} />
                <Button
                  variant="row"
                  data-field="compare-engines"
                  className={`${rowClass({ cursor: false })} flex-none hover:bg-hover`}
                  onClick={() => compare.set(!compare.on)}
                >
                  <span>{t(compare.on ? "compare.oneEngine" : "compare.severalEngines")}</span>
                  {several && compare.ids.length > 1 && (
                    <span className={`${DIM} text-muted-foreground`}>
                      {t("compare.starts", { count: compare.ids.length })}
                    </span>
                  )}
                </Button>
              </>
            )}
          </>
        }
      />
    )
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Tab" || e.key === "Enter") return e.stopPropagation()
    if (e.key !== "Escape" || !(view || listing) || e.nativeEvent.isComposing) return
    e.preventDefault()
    e.stopPropagation()
    e.nativeEvent.stopImmediatePropagation()
    up()
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset does not lay out as a flex column in every browser
    <div
      role="group"
      aria-labelledby={label}
      data-engine-panel
      className={props.inDialog ? ENGINE_MENU_IN_DIALOG : ENGINE_MENU}
      onKeyDown={onKeyDown}
    >
      <span id={label} className="sr-only">
        {t("enginePick.title")}
      </span>
      {menu()}
      {props.foot && !view && !listing && (
        <div className="flex flex-none flex-col gap-2 border-t-hairline border-t-border px-edge-4 py-3 motion-safe:animate-fade-in w-narrow:px-5 w-narrow:pb-0">
          {props.foot}
        </div>
      )}
    </div>
  )
}
