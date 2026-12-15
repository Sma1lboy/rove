import { IconTerminal2 } from "@tabler/icons-react"
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { t } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import { EngineChip, type EnginePicks } from "./new-session-engines.tsx"
import { ChipPopover } from "./new-session-menus.tsx"
import { pickerKey } from "./new-session-picker-keys.ts"
import { SHELL } from "./new-session-shell.ts"
import { type ComposerEngine, type Tune, tuneFor } from "./new-session.ts"
import { hideTip, lastInputWasKey, showTip } from "./tooltip.ts"
import { Button } from "./ui/button.tsx"
import { CHECK, CLIP, HEADING, MENU_INPUT, RULE, rowClass } from "./ui/composer.ts"
import { EngineIcon, type EngineIconData } from "./ui/engine-icon.tsx"
import { Mark } from "./ui/glyph.tsx"
import { Swap } from "./ui/motion.tsx"

export interface PickerEngine extends ComposerEngine {
  readonly name: string
  readonly icon?: EngineIconData
}

export interface Honours {
  readonly model: boolean
  readonly effort: boolean
  readonly note?: string
}

const LONG = 8
const GAP = 4

const THUMB =
  "pointer-events-none absolute top-0 left-0 rounded-sm bg-primary-soft ring-1 ring-primary/30 ring-inset transition-transform duration-200 ease-snap motion-reduce:transition-none"
const TILE =
  "relative flex flex-none items-center justify-center rounded-sm text-muted-foreground transition-colors duration-120 hover:bg-accent hover:text-foreground disabled:cursor-default disabled:opacity-40 motion-reduce:transition-none aria-checked:text-foreground"
const COL = "flex min-h-0 min-w-0 flex-col"
const LIST = "flex min-h-0 flex-1 flex-col gap-px overflow-y-auto"
const GRID = "grid grid-cols-4 gap-1.5"
const GRID_ROW =
  "flex h-10 min-w-0 items-center justify-center rounded-sm border-hairline border-border px-0.5 text-body text-foreground transition-colors duration-120 motion-reduce:transition-none aria-checked:border-primary/45 aria-checked:bg-primary-soft"

export const effortLabel = (level: string): string => {
  const key = `enginePicker.levels.${level}`
  const text = t(key)
  return text === key ? level : text
}

const tail = (id: string): string => id.slice(id.lastIndexOf("/") + 1) || id

function modelLabel(engine: PickerEngine | undefined, id: string): string {
  return engine?.models?.find((m) => m.id === id)?.label ?? id
}

function distinctIcons(engines: readonly PickerEngine[]): ReadonlyMap<string, EngineIconData | undefined> {
  const seen = new Set<string>()
  return new Map(
    engines.map((e) => {
      const key = e.icon ? JSON.stringify(e.icon) : ""
      if (!key || seen.has(key)) return [e.id, undefined]
      seen.add(key)
      return [e.id, e.icon]
    }),
  )
}

function EngineMark(props: { engine: PickerEngine; icon: EngineIconData | undefined }) {
  if (props.engine.id === SHELL) return <IconTerminal2 className="size-4 flex-none" aria-hidden="true" stroke={1.75} />
  return <EngineIcon icon={props.icon} seed={props.engine.name} />
}

export function useEngineTunes(engines: readonly ComposerEngine[], machineThere: string | null) {
  const [tunes, setTunes] = useState<Readonly<Record<string, Tune>>>({})
  const honours = (e: PickerEngine | undefined): Honours => {
    const shell = e?.id === SHELL
    const note =
      machineThere !== null
        ? t("enginePicker.there", { machine: machineThere })
        : shell
          ? t("enginePicker.shell")
          : e?.acceptsModel === false
            ? t("enginePicker.own", { engine: e.name })
            : undefined
    const effort = machineThere === null && !shell && (e?.effortLevels?.length ?? 0) > 0
    return { model: !note && e !== undefined, effort, note }
  }
  const tuneOf = (id: string): Tune => {
    const row = engines.find((e) => e.id === id) as PickerEngine | undefined
    const picked = tuneFor(row, tunes[id])
    const ok = honours(row)
    return { model: ok.model ? picked.model : "", effort: ok.effort ? picked.effort : "" }
  }
  const setTune = (id: string, next: Partial<Tune>) => setTunes((now) => ({ ...now, [id]: { ...tuneOf(id), ...next } }))
  return { honours, tuneOf, setTune }
}

export function EngineSlot(props: {
  choice: Parameters<typeof EngineChip>[0]["choice"]
  picks: EnginePicks
  available: boolean
  missing: ReadonlySet<string> | undefined
  tunes: ReturnType<typeof useEngineTunes>
}) {
  const { choice, picks, tunes } = props
  if (picks.comparing)
    return <EngineChip choice={choice} picks={picks} available={props.available} missing={props.missing} />
  const compare = props.available && choice.engines.length > 1 ? () => picks.setComparing(true) : undefined
  return (
    <EnginePicker
      engines={choice.engines as readonly PickerEngine[]}
      engine={choice.engine}
      onEngine={choice.setEngine}
      tune={tunes.tuneOf}
      onTune={tunes.setTune}
      honours={tunes.honours}
      missing={props.missing}
      onCompare={compare}
    />
  )
}

function EnginePicker(props: {
  engines: readonly PickerEngine[]
  engine: string
  onEngine: (id: string) => void
  tune: (id: string) => Tune
  onTune: (id: string, next: Partial<Tune>) => void
  honours: (engine: PickerEngine | undefined) => Honours
  missing?: ReadonlySet<string>
  onCompare?: () => void
}) {
  const icons = distinctIcons(props.engines)
  const current = props.engines.find((e) => e.id === props.engine)
  const tune = props.tune(props.engine)
  const model = tune.model ? modelLabel(current, tune.model) : ""
  const name = current?.name ?? (props.engine || t("newSession.engine"))
  const title = [name, model, tune.effort ? effortLabel(tune.effort) : ""].filter(Boolean).join(" · ")
  return (
    <ChipPopover
      field="engine"
      yields
      align="end"
      sans
      gap={GAP}
      title={title}
      label={
        <>
          <Swap on={props.engine} appear={false} className="flex flex-none">
            {current ? <EngineMark engine={current} icon={icons.get(current.id)} /> : null}
          </Swap>
          <span data-engine-name className="flex min-w-0 items-center gap-1.5 @max-sm/bar:group-data-tight/bar:sr-only">
            <Swap on={model ? tune.model : props.engine} appear={false} className={CLIP}>
              {model ? tail(model) : name}
            </Swap>
            {tune.effort && (
              <>
                <span className="h-3 w-px flex-none bg-border" aria-hidden="true" />
                <Swap on={tune.effort} appear={false} className="flex-none text-subtle-foreground">
                  {effortLabel(tune.effort)}
                </Swap>
              </>
            )}
          </span>
        </>
      }
    >
      {(close) => <PickerBody {...props} icons={icons} close={close} />}
    </ChipPopover>
  )
}

function Row(props: {
  col: "model" | "effort"
  value: string
  checked: boolean
  grid?: boolean
  onPick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="row"
      role="menuitemradio"
      aria-checked={props.checked}
      data-col={props.col}
      data-value={props.value}
      className={
        props.grid
          ? GRID_ROW
          : `${rowClass({ cursor: false })} flex-none hover:bg-accent ${props.checked && props.value ? "bg-selected" : ""}`
      }
      onClick={props.onPick}
    >
      <span className={props.grid ? "line-clamp-2 text-center leading-tight" : CLIP}>{props.children}</span>
      {props.checked && !props.grid && (
        <span className={CHECK} aria-hidden="true">
          <Mark is="check" />
        </span>
      )}
    </Button>
  )
}

function PickerBody(
  props: Parameters<typeof EnginePicker>[0] & {
    icons: ReadonlyMap<string, EngineIconData | undefined>
    close: () => void
  },
) {
  const narrow = useNarrow()
  const [query, setQuery] = useState("")
  const engine = props.engines.find((e) => e.id === props.engine)
  const honours = props.honours(engine)
  const tune = props.tune(props.engine)
  const models = honours.model ? (engine?.models ?? []) : []
  const levels = honours.effort ? (engine?.effortLevels ?? []) : []
  const long = models.length > LONG
  const q = query.trim().toLowerCase()
  const shown = q ? models.filter((m) => `${m.id} ${m.label ?? ""}`.toLowerCase().includes(q)) : models
  const group = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLSpanElement>(null)
  const body = useRef<HTMLDivElement>(null)

  const reveal = (on: HTMLElement) => {
    const box = group.current
    const view = box?.parentElement
    if (!box || !view) return
    const top = box.offsetTop + on.offsetTop
    const left = box.offsetLeft + on.offsetLeft
    if (top < view.scrollTop) view.scrollTop = top - 4
    else if (top + on.offsetHeight > view.scrollTop + view.clientHeight)
      view.scrollTop = top + on.offsetHeight - view.clientHeight + 4
    if (left < view.scrollLeft) view.scrollLeft = left - 4
    else if (left + on.offsetWidth > view.scrollLeft + view.clientWidth)
      view.scrollLeft = left + on.offsetWidth - view.clientWidth + 4
  }
  const place = (snap: boolean) => {
    const box = group.current
    const el = thumb.current
    const on = box?.querySelector<HTMLElement>("[aria-checked=true]")
    if (!el) return
    el.style.opacity = on ? "1" : "0"
    if (!on) return
    if (snap) el.style.transition = "none"
    el.style.width = `${on.offsetWidth}px`
    el.style.height = `${on.offsetHeight}px`
    el.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`
    reveal(on)
    if (snap) {
      void el.offsetWidth
      el.style.transition = ""
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new pick slides; place reads refs only
  useLayoutEffect(() => place(false), [props.engine])
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a resize of the icon group itself snaps
  useLayoutEffect(() => {
    const box = group.current
    if (!box) return
    let size = ""
    const watch = new ResizeObserver(() => {
      const now = `${box.offsetWidth}x${box.offsetHeight}`
      if (now !== size) place(true)
      size = now
    })
    watch.observe(box)
    place(true)
    return () => watch.disconnect()
  }, [narrow])

  useLayoutEffect(() => {
    const box = group.current
    const on = box?.querySelector<HTMLElement>("[aria-checked=true]")
    const scroller = box?.parentElement
    if (box && on && scroller) {
      scroller.scrollTop = box.offsetTop + on.offsetTop - scroller.clientHeight / 2 + on.offsetHeight / 2
      scroller.scrollLeft = box.offsetLeft + on.offsetLeft - scroller.clientWidth / 2 + on.offsetWidth / 2
    }
    on?.focus({ preventScroll: true })
  }, [])

  const pickEngine = (id: string) => {
    if (id === props.engine) return
    setQuery("")
    props.onEngine(id)
  }
  const pickModel = (id: string) => {
    props.onTune(props.engine, { model: id })
    if (levels.length === 0) props.close()
  }
  const pickEffort = (level: string) => {
    props.onTune(props.engine, { effort: level })
    props.close()
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) =>
    body.current &&
    pickerKey(e, body.current, {
      narrow,
      columns: ["engine", "model", ...(levels.length ? ["effort"] : [])],
      find: document.getElementById("engine-picker-find"),
      onFindEnter: () => shown[0] && pickModel(shown[0].id),
    })

  const tip = (el: HTMLElement, text: string) => showTip(el, text, narrow ? "top" : "left")
  const rail = (
    <div
      className={
        narrow
          ? "flex-none border-b-hairline border-b-border px-3 pt-1 pb-2"
          : "relative w-11 flex-none border-r-hairline border-r-border"
      }
    >
      <div
        className={
          narrow
            ? "overflow-x-auto [scrollbar-width:none]"
            : "absolute inset-0 flex flex-col overflow-y-auto p-1.5 [scrollbar-width:none]"
        }
      >
        <div
          ref={group}
          className={
            narrow ? "relative flex w-max min-w-full gap-1" : "relative mt-auto flex flex-col items-center gap-1"
          }
        >
          <span ref={thumb} className={THUMB} aria-hidden="true" />
          {props.engines.map((e) => {
            const gone = props.missing?.has(e.id) === true
            const signIn = e.installed === true && e.ready === false
            const label = gone
              ? t("newSession.engineMissing", { engine: e.name })
              : signIn
                ? `${e.name} · ${t("newSession.engineSignIn")}`
                : e.name
            return (
              <Button
                key={e.id}
                variant="row"
                role="menuitemradio"
                aria-checked={e.id === props.engine}
                aria-label={label}
                data-col="engine"
                data-engine={e.id}
                disabled={gone}
                className={`${TILE} ${narrow ? "h-11 min-w-11 flex-1" : "size-8"} ${signIn ? "opacity-60" : ""}`}
                onClick={() => pickEngine(e.id)}
                onPointerEnter={(ev) => ev.pointerType !== "touch" && tip(ev.currentTarget, label)}
                onPointerLeave={hideTip}
                onFocus={(ev) => lastInputWasKey() && tip(ev.currentTarget, label)}
                onBlur={hideTip}
              >
                <EngineMark engine={e} icon={props.icons.get(e.id)} />
              </Button>
            )
          })}
        </div>
      </div>
    </div>
  )

  const dflt = t("newSession.modelDefault")
  const modelRows = (
    <>
      {shown.map((m) => (
        <Row key={m.id} col="model" value={m.id} checked={tune.model === m.id} onPick={() => pickModel(m.id)}>
          {m.label ?? m.id}
        </Row>
      ))}
      {q && shown.length === 0 && <p className="m-0 px-2 py-1 text-muted-foreground">{t("enginePicker.none")}</p>}
    </>
  )
  const modelDefault = (
    <Row col="model" value="" checked={!tune.model} onPick={() => pickModel("")}>
      {dflt}
    </Row>
  )
  const effortRows = [...levels, ""].map((level) => (
    <Row
      key={level || "default"}
      col="effort"
      value={level}
      checked={tune.effort === level}
      grid={narrow}
      onPick={() => pickEffort(level)}
    >
      {level ? effortLabel(level) : dflt}
    </Row>
  ))

  return (
    <div
      ref={body}
      role="menu"
      className={narrow ? "flex min-h-0 flex-col" : "flex min-h-0 w-84 flex-col"}
      onKeyDown={onKey}
    >
      {long && (
        <Swap on={props.engine} appear={false} className="block flex-none">
          <input
            id="engine-picker-find"
            className={MENU_INPUT}
            placeholder={t("enginePicker.search")}
            aria-label={t("enginePicker.search")}
            spellCheck={false}
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </Swap>
      )}
      <div className={narrow ? "flex min-h-0 flex-col overflow-y-auto" : "flex min-h-48 flex-1"}>
        {rail}
        <div className={`${COL} flex-1 ${narrow ? "px-3" : "p-1.5"}`}>
          <p className={HEADING}>{t("newSession.model")}</p>
          <Swap on={props.engine} appear={false} className={`${COL} flex-1`}>
            {honours.note ? (
              <p className="m-0 px-2 py-1 text-muted-foreground">{honours.note}</p>
            ) : (
              <>
                <div className={LIST}>
                  {modelRows}
                  {!long && <div className={narrow ? "" : "mt-auto"}>{modelDefault}</div>}
                </div>
                {long && <div className="flex-none border-t-hairline border-t-border pt-px">{modelDefault}</div>}
              </>
            )}
          </Swap>
        </div>
        {levels.length > 0 && (
          <div
            className={
              narrow
                ? `${COL} border-t-hairline border-t-border px-3 pt-1 pb-3`
                : `${COL} w-28 flex-none border-l-hairline border-l-border p-1.5`
            }
          >
            <p className={HEADING}>{t("enginePicker.effort")}</p>
            <Swap on={props.engine} appear={false} className={narrow ? GRID : `${LIST}`}>
              {narrow
                ? effortRows
                : [
                    ...effortRows.slice(0, -1),
                    <div key="d" className="mt-auto">
                      {effortRows.at(-1)}
                    </div>,
                  ]}
            </Swap>
          </div>
        )}
      </div>
      {props.onCompare && (
        <>
          <div className={RULE} />
          <Button
            variant="row"
            className={`${rowClass({ cursor: false })} mx-1.5 mb-1.5 w-auto hover:bg-accent`}
            data-field="compare-engines"
            onClick={() => {
              props.close()
              props.onCompare?.()
            }}
          >
            {t("compare.severalEngines")}
          </Button>
        </>
      )}
    </div>
  )
}
