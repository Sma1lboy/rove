import { MAGPIE_ICON } from "@sma1lboy/rove-core/engine/screen/engine-icons.ts"
import { Button, ROOMY_HIT } from "@sma1lboy/rove-ui/button.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type Flip, Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { type ReactNode, useState } from "react"
import { t, tuiCopy } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import {
  type BuiltinModRow,
  InstallForm,
  type ModRow,
  askInstall,
  manifestUrl,
  type useBuiltinMods,
} from "../settings/settings-mods.tsx"
import { openPage } from "../shell/layout.ts"
import { openNewSession } from "../ui.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import {
  MOD_CARD,
  MOD_CARD_DESC,
  MOD_CARD_HEAD,
  MOD_CARD_ICON,
  MOD_CARD_MARK,
  MOD_CARD_META,
  MOD_CARD_NAME,
  MOD_CARD_TEXT,
  MOD_FEATURE,
  MOD_FEATURE_LINE,
  MOD_FEATURE_TEXT,
  MOD_GRID,
  MOD_GROUP,
  MOD_GROUP_HEAD,
  MOD_GROUP_LABEL,
} from "../ui/pages/mods.ts"
import { type BoardCard, ExampleBoard } from "../ui/pages/showcase.tsx"

export const FLOW_REF = "sma1lboy/rove-mods/github-flow"
const FLOW_ID = "rove.github-flow"
const m = (key: string, params?: Record<string, string | number>): string => t(`mods.manage.${key}`, params)

export const hasFlow = (mods: readonly Pick<ModRow, "id">[] | undefined): boolean =>
  mods?.some((mod) => mod.id === FLOW_ID) === true

function monogram(name: string): string {
  const words = name.split(/[\s._-]+/).filter(Boolean)
  const tail = name.includes(".") && !name.includes(" ") ? words.slice(-1) : words
  return tail
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("")
}

export type ModGlyph = IconName | EngineIconData

const BUILTIN_ABOUT: Readonly<Record<string, string>> = {
  kanban: "kanbanDesc",
  issues: "issuesDesc",
  magpie: "magpieDesc",
}

type BuiltinCopy = { readonly id: string; readonly name: string; readonly description: string }

export function builtinName(mod: BuiltinCopy): string {
  const { nav } = tuiCopy("tasks")
  return mod.id === "kanban" ? nav.kanban : mod.id === "issues" ? nav.issues : mod.name
}

export function builtinAbout(mod: BuiltinCopy): string {
  const key = BUILTIN_ABOUT[mod.id]
  return key ? m(key) : mod.description
}

export const BUILTIN_GLYPH: Readonly<Record<string, ModGlyph>> = {
  kanban: "layout-kanban",
  issues: "circle-dot",
  magpie: MAGPIE_ICON,
}

export function ModMark({ name, icon, glyph }: { name: string; icon?: string; glyph?: ModGlyph }) {
  if (icon) return <img className={MOD_CARD_ICON} src={icon} alt="" />
  return (
    <span className={MOD_CARD_MARK} aria-hidden="true">
      {typeof glyph === "string" ? (
        <Icon name={glyph} size="md" />
      ) : glyph ? (
        <EngineIcon icon={glyph} />
      ) : (
        monogram(name)
      )}
    </span>
  )
}

export function ModCard(props: {
  name: string
  meta: string
  description: string
  icon?: string
  glyph?: ModGlyph
  on?: boolean
  onFlip?: Flip
  action?: ReactNode
}) {
  return (
    <article className={MOD_CARD}>
      <div className={MOD_CARD_HEAD}>
        <ModMark name={props.name} icon={props.icon} glyph={props.glyph} />
        <div className={MOD_CARD_TEXT}>
          <span className={MOD_CARD_NAME} title={props.name}>
            {props.name}
          </span>
          <span className={MOD_CARD_META} title={props.meta}>
            {props.meta}
          </span>
        </div>
        {props.action}
        {props.onFlip && <Switch on={props.on === true} aria-label={props.name} onFlip={props.onFlip} />}
      </div>
      <p className={MOD_CARD_DESC} title={props.description}>
        {codeText(props.description)}
      </p>
    </article>
  )
}

export interface MarketRow {
  readonly ref: string
  readonly desc: string
  readonly stars: number | null
  readonly firstParty: boolean
  readonly installed: boolean
}

export type Featured = "flow" | "kanban"

const REFS = { flow: ["#231", "#228", "#226"], kanban: ["01", "02", "03"] } as const
const TONES = { flow: ["accent", "attention", "success"], kanban: [undefined, "accent", "success"] } as const

export const boardOf = (id: Featured): BoardCard[] =>
  REFS[id].map((ref, n) => ({
    ref,
    lane: m(`${id}Lane${n}`),
    title: m(`${id}Card${n}`),
    state: m(`${id}State${n}`),
    next: m(`${id}Next${n}`),
    tone: TONES[id][n],
  }))

function Feature(props: { id: Featured; name: string; meta: string; glyph: IconName; children: ReactNode }) {
  return (
    <section key={props.id} className={MOD_FEATURE} data-mod-feature={props.id}>
      <div className={MOD_FEATURE_TEXT}>
        <div className={MOD_CARD_HEAD}>
          <ModMark name={props.name} glyph={props.glyph} />
          <div className={MOD_CARD_TEXT}>
            <h2 className={`m-0 ${MOD_CARD_NAME}`}>{props.name}</h2>
            <span className={MOD_CARD_META}>{props.meta}</span>
          </div>
        </div>
        <p className={MOD_FEATURE_LINE}>{m(`${props.id}Line`)}</p>
        <p className={MOD_CARD_DESC}>{m(`${props.id}Desc`)}</p>
        {props.children}
      </div>
      <ExampleBoard name={props.name} note={m("exNote")} hint={m("exHint")} cards={boardOf(props.id)} />
    </section>
  )
}

const ACTIONS_ROW = "flex flex-wrap items-center gap-x-4 gap-y-2"

export function InstallFromGithub({ model, onDone }: { model: AppModel; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [spec, setSpec] = useState("")
  return (
    <div className={MOD_GROUP}>
      <Button variant="link" className="self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        {m("installLabel")}
      </Button>
      <Fold open={open}>
        <div className="flex max-w-md flex-col gap-2 p-px">
          <InstallForm model={model} spec={spec} onSpec={setSpec} onDone={onDone} />
          <p className={MOD_CARD_DESC}>{m("installHint")}</p>
        </div>
      </Fold>
    </div>
  )
}

export function ModMarket(props: {
  model: AppModel
  mods: readonly ModRow[] | undefined
  builtin: ReturnType<typeof useBuiltinMods>
  featured: Featured | null
  onFeature: (id: Featured) => void
  onDone: () => void
}) {
  const { model, builtin, onFeature } = props
  const read = useRemembered<{ entries: MarketRow[]; offline: boolean }>(model.client, "plugins.market", undefined)
  const entries = read.value?.entries ?? []
  const flow = entries.find((entry) => entry.ref.toLowerCase() === FLOW_REF)
  const flowOn = flow?.installed === true || hasFlow(props.mods)
  const kanban = builtin.mods?.find((mod) => mod.id === "kanban")
  const install = (ref: string) =>
    askInstall(model, ref, () => {
      read.reload()
      props.onDone()
    })
  const wanted = props.featured ?? (flowOn && kanban && !builtin.installed.has("kanban") ? "kanban" : "flow")
  const known = { flow: !!flow, kanban: !!kanban }
  const settled = read.value !== undefined || read.failed
  const shown = known[wanted] ? wanted : settled ? (["flow", "kanban"] as const).find((id) => known[id]) : undefined
  const flip = (mod: BuiltinModRow) => builtin.flip(mod)
  const preview = (id: Featured) => (
    <Button size="sm" onClick={() => onFeature(id)}>
      {m("preview")}
    </Button>
  )
  return (
    <>
      {!read.value && <SectionPending failed={read.failed} error={read.error} onRetry={read.reload} rows={3} />}
      {shown === "flow" && flow && (
        <Feature key="flow" id="flow" name="GitHub Flow" meta={m("flowMeta")} glyph="brand-github">
          <div className={ACTIONS_ROW}>
            {flowOn ? (
              <span className="text-meta text-success">{m("installed")}</span>
            ) : (
              <Button tone="primary" onClick={() => install(flow.ref)}>
                {m("review")}
              </Button>
            )}
            <a
              className={`${ROOMY_HIT} inline-flex items-center gap-1 text-meta text-primary hover:underline`}
              href={manifestUrl(flow.ref) ?? undefined}
              target="_blank"
              rel="noreferrer"
            >
              {m("manifest")}
              <Icon name="external" size="xs" />
            </a>
          </div>
          <p className={MOD_CARD_DESC}>{m("needsGithub")}</p>
        </Feature>
      )}
      {shown === "kanban" && kanban && (
        <Feature
          key="kanban"
          id="kanban"
          name={builtinName(kanban)}
          meta={t("settings.mods.builtIn")}
          glyph="layout-kanban"
        >
          <div className={ACTIONS_ROW}>
            {builtin.installed.has("kanban") ? (
              <>
                <Button tone="primary" onClick={() => openPage("kanban")}>
                  {m("open")}
                </Button>
                <Button variant="link" onClick={() => void flip(kanban).catch(() => {})}>
                  {m("turnOff")}
                </Button>
              </>
            ) : (
              <Button tone="primary" onClick={() => void flip(kanban).catch(() => {})}>
                {m("enable")}
              </Button>
            )}
          </div>
        </Feature>
      )}
      <section className={MOD_GROUP}>
        <div className={MOD_GROUP_HEAD}>
          <h2 className={MOD_GROUP_LABEL}>{m("also")}</h2>
        </div>
        {read.value?.offline && <p className={MOD_CARD_DESC}>{m("offline")}</p>}
        <div className={`${MOD_GRID} ${read.value ? staleClass(read.stale) : ""}`}>
          {flow && shown !== "flow" && (
            <ModCard
              name="GitHub Flow"
              glyph="brand-github"
              meta={flowOn ? m("installed") : m("byRove")}
              description={m("flowTry")}
              action={preview("flow")}
            />
          )}
          {builtin.mods?.map((mod) =>
            mod.id === "kanban" ? (
              shown !== "kanban" && (
                <ModCard
                  key={mod.id}
                  name={builtinName(mod)}
                  glyph="layout-kanban"
                  meta={t("settings.mods.builtIn")}
                  description={m("kanbanLine")}
                  action={preview("kanban")}
                />
              )
            ) : (
              <ModCard
                key={mod.id}
                name={builtinName(mod)}
                glyph={BUILTIN_GLYPH[mod.id]}
                meta={t("settings.mods.builtIn")}
                description={builtinAbout(mod)}
                on={builtin.installed.has(mod.id)}
                onFlip={() => flip(mod)}
              />
            ),
          )}
          {entries
            .filter((entry) => entry !== flow)
            .map((entry) => (
              <ModCard
                key={entry.ref}
                name={entry.ref.split("/").at(-1) ?? entry.ref}
                meta={
                  entry.firstParty
                    ? m("byRove")
                    : [entry.ref.split("/")[0], entry.stars !== null && `★ ${entry.stars}`].filter(Boolean).join(" · ")
                }
                description={entry.desc}
                action={
                  entry.installed ? (
                    <span className={MOD_CARD_META}>{m("installed")}</span>
                  ) : (
                    <Button size="sm" onClick={() => install(entry.ref)}>
                      {m("review")}
                    </Button>
                  )
                }
              />
            ))}
          <ModCard
            name={m("makeName")}
            glyph="terminal"
            meta={m("makeMeta")}
            description={m("makeDesc")}
            action={
              <Button size="sm" onClick={() => openNewSession(undefined, undefined, undefined, m("makePrompt"), true)}>
                {m("makeGo")}
              </Button>
            }
          />
        </div>
      </section>
      <InstallFromGithub
        model={model}
        onDone={() => {
          read.reload()
          props.onDone()
        }}
      />
    </>
  )
}
