import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { Sheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, type Ref, useState } from "react"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { showInRail } from "../rail/rail-hidden.ts"
import {
  type BuiltinModRow,
  InstallForm,
  type ModRow,
  askInstall,
  askRemove,
  manifestUrl,
  setModEnabled,
  type useBuiltinMods,
} from "../settings/settings-mods.tsx"
import { openPage } from "../shell/layout.ts"
import { openNewSession } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { MOD_ABOUT, MOD_CARD_META } from "../ui/pages/mods.ts"
import { Example, ExampleLine } from "../ui/pages/showcase.tsx"
import { PHONE_FOOT_SWITCH, PhonePage } from "../ui/phone/phone.tsx"
import { PageTabs } from "../ui/shell/page-frame.tsx"
import { PG_SUB } from "../ui/shell/page.ts"
import { about, modMeta, openWidgets, widgetCount } from "./mod-facts.tsx"
import {
  BUILTIN_GLYPH,
  FLOW_REF,
  type Featured,
  type MarketRow,
  ModMark,
  boardOf,
  builtinAbout,
  builtinName,
  hasFlow,
} from "./mod-market.tsx"
import { useHiddenPages } from "./pages-host.tsx"

const m = (key: string, params?: Record<string, string | number>): string => t(`mods.manage.${key}`, params)

interface Act {
  readonly label: string
  readonly danger?: boolean
  readonly run: () => void
}

interface Detail {
  readonly key: string
  readonly name: string
  readonly mark: ReactNode
  readonly line: string
  readonly about: string
  readonly meta: string
  readonly state?: { readonly text: string; readonly on: boolean }
  readonly example?: Featured
  readonly form?: (close: () => void) => ReactNode
  readonly needs?: string
  readonly manifest?: string | null
  readonly primary?: Act
  readonly others?: readonly Act[]
}

type Builtin = ReturnType<typeof useBuiltinMods>

const stateOf = (on: boolean) => ({ text: m(on ? "on" : "off"), on })
const installedState = (on: boolean) => ({ text: m(on ? "installed" : "notInstalled"), on })

function builtinDetail(builtin: Builtin, mod: BuiltinModRow): Detail {
  const on = builtin.installed.has(mod.id)
  const kanban = mod.id === "kanban"
  const flip = { label: m(on ? "turnOff" : "enable"), run: () => void builtin.flip(mod).catch(() => {}) }
  return {
    key: `builtin:${mod.id}`,
    name: builtinName(mod),
    mark: <ModMark name={mod.name} glyph={BUILTIN_GLYPH[mod.id]} />,
    line: kanban ? m("kanbanLine") : builtinAbout(mod),
    about: builtinAbout(mod),
    meta: t("settings.mods.builtIn"),
    state: stateOf(on),
    example: kanban ? "kanban" : undefined,
    primary: on && kanban ? { label: m("open"), run: () => openPage("kanban") } : flip,
    others: on && kanban ? [flip] : undefined,
  }
}

function ModSheet({ detail, onClose }: { detail: Detail; onClose: () => void }) {
  const press = (close: () => void, act: Act) => () => {
    close()
    act.run()
  }
  return (
    <Sheet
      label={detail.name}
      onClose={onClose}
      header={() => (
        <div className="flex items-center gap-3 px-5 pt-2 pb-3">
          {detail.mark}
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="m-0 truncate font-sans text-title font-semibold text-foreground">{detail.name}</h2>
            {detail.meta && <span className={MOD_CARD_META}>{detail.meta}</span>}
          </div>
          {detail.state && (
            <span
              className={`flex-none font-sans text-meta ${detail.state.on ? "text-success" : "text-muted-foreground"}`}
            >
              {detail.state.text}
            </span>
          )}
        </div>
      )}
    >
      {(close) => (
        <>
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 pb-1" data-mod-sheet={detail.key}>
            <p className={MOD_ABOUT}>{codeText(detail.about)}</p>
            {detail.example && (
              <figure className="pointer-events-none m-0 select-none" data-mod-example>
                <Example label={detail.name} note={m("exNote")}>
                  {boardOf(detail.example).map((card) => (
                    <ExampleLine
                      key={card.ref}
                      icon="circle-dot"
                      title={card.title}
                      note={card.lane}
                      state={card.state}
                      tone={card.tone}
                    />
                  ))}
                </Example>
              </figure>
            )}
            {detail.form?.(close)}
            {detail.needs && <p className="m-0 font-sans text-meta text-muted-foreground">{detail.needs}</p>}
          </div>
          <div className="flex flex-none flex-wrap items-center justify-end gap-2.5 px-5 pt-3">
            {detail.manifest && (
              <a
                className="mr-auto inline-flex min-h-11 items-center gap-1 font-sans text-body text-primary hover:underline"
                href={detail.manifest}
                target="_blank"
                rel="noreferrer"
              >
                {m("manifest")}
                <Icon name="external" size="xs" />
              </a>
            )}
            {detail.others?.map((act) => (
              <Button
                key={act.label}
                variant={act.danger ? "linkDanger" : undefined}
                className={`text-body first:mr-auto ${act.danger ? "min-h-11 px-1" : "px-4"}`}
                onClick={press(close, act)}
              >
                {act.label}
              </Button>
            ))}
            {detail.primary && (
              <Button tone="primary" className="px-5 text-body" onClick={press(close, detail.primary)}>
                {detail.primary.label}
              </Button>
            )}
          </div>
        </>
      )}
    </Sheet>
  )
}

function ModGroups({ groups }: { groups: readonly { readonly label?: string; readonly rows: readonly Detail[] }[] }) {
  const [shown, setShown] = useState<string | null>(null)
  const detail = groups.flatMap((group) => group.rows).find((row) => row.key === shown)
  return (
    <>
      {groups.map(
        (group, at) =>
          group.rows.length > 0 && (
            <PhoneGroup key={group.label ?? at} label={group.label}>
              {group.rows.map((row) => (
                <PhoneListRow
                  key={row.key}
                  lead={row.mark}
                  title={row.name}
                  subtitle={row.line || row.meta}
                  trailing={
                    row.state && (
                      <span
                        className={`flex-none font-sans text-meta ${row.state.on ? "text-success" : "text-subtle-foreground"}`}
                      >
                        {row.state.text}
                      </span>
                    )
                  }
                  onClick={() => setShown(row.key)}
                />
              ))}
            </PhoneGroup>
          ),
      )}
      {detail && <ModSheet key={detail.key} detail={detail} onClose={() => setShown(null)} />}
    </>
  )
}

interface ListProps {
  readonly model: AppModel
  readonly mods: readonly ModRow[] | undefined
  readonly builtin: Builtin
  readonly reload: () => void
}

function useGithubRow(model: AppModel, onDone: () => void): Detail {
  const [spec, setSpec] = useState("")
  return {
    key: "github",
    name: m("installLabel"),
    mark: <ModMark name={m("installLabel")} glyph="add" />,
    line: m("installLine"),
    about: m("installHint"),
    meta: "",
    form: (close) => <InstallForm model={model} spec={spec} onSpec={setSpec} onAsk={close} onDone={onDone} />,
  }
}

function PhoneMarket({ model, mods, builtin, reload }: ListProps) {
  const read = useRemembered<{ entries: MarketRow[]; offline: boolean }>(model.client, "plugins.market", undefined)
  const done = () => {
    read.reload()
    reload()
  }
  const install = (ref: string) => askInstall(model, ref, done)
  const github = useGithubRow(model, done)
  const entries = read.value?.entries ?? []
  const flow = entries.find((entry) => entry.ref.toLowerCase() === FLOW_REF)
  const flowOn = flow?.installed === true || hasFlow(mods)
  const featured: Detail[] = flow
    ? [
        {
          key: "flow",
          name: "GitHub Flow",
          mark: <ModMark name="GitHub Flow" glyph="brand-github" />,
          line: m("flowLine"),
          about: m("flowDesc"),
          meta: m("flowMeta"),
          state: installedState(flowOn),
          example: "flow",
          needs: m("needsGithub"),
          manifest: manifestUrl(flow.ref),
          primary: flowOn ? undefined : { label: m("review"), run: () => install(flow.ref) },
        },
      ]
    : []
  const found: Detail[] = entries
    .filter((entry) => entry !== flow)
    .map((entry) => {
      const name = entry.ref.split("/").at(-1) ?? entry.ref
      return {
        key: entry.ref,
        name,
        mark: <ModMark name={name} />,
        line: entry.desc,
        about: entry.desc,
        meta: entry.firstParty
          ? m("byRove")
          : [entry.ref.split("/")[0], entry.stars !== null && `★ ${entry.stars}`].filter(Boolean).join(" · "),
        state: installedState(entry.installed),
        manifest: manifestUrl(entry.ref),
        primary: entry.installed ? undefined : { label: m("review"), run: () => install(entry.ref) },
      }
    })
  const make: Detail = {
    key: "make",
    name: m("makeName"),
    mark: <ModMark name={m("makeName")} glyph="terminal" />,
    line: m("makeDesc"),
    about: m("makeDesc"),
    meta: m("makeMeta"),
    primary: {
      label: m("makeGo"),
      run: () => openNewSession(undefined, undefined, undefined, m("makePrompt"), true),
    },
  }
  return (
    <>
      {read.value?.offline && <p className={PG_SUB}>{m("offline")}</p>}
      {!read.value && <SectionPending failed={read.failed} error={read.error} onRetry={read.reload} rows={3} />}
      <div className={`flex flex-col gap-5 ${read.value ? staleClass(read.stale) : ""}`}>
        <ModGroups
          groups={[
            { rows: [make, github] },
            { rows: [...found, ...featured, ...(builtin.mods ?? []).map((mod) => builtinDetail(builtin, mod))] },
          ]}
        />
      </div>
    </>
  )
}

function PhoneInstalled({ model, mods, builtin, reload, stale }: ListProps & { stale: boolean }) {
  const github = useGithubRow(model, reload)
  const hidden = useHiddenPages(model).map(
    (link): Detail => ({
      key: link.id,
      name: link.label,
      mark: link.mark?.("lg") ?? <Icon name={link.icon} size="lg" />,
      line: "",
      about: "",
      meta: "",
      primary: { label: t("rail.hidden.show"), run: () => showInRail(link.id) },
      others: [{ label: m("open"), run: link.onOpen }],
    }),
  )
  const own: Detail[] = (mods ?? []).map((p) => ({
    key: p.id,
    name: p.name ?? p.id,
    mark: <ModMark name={p.name ?? p.id} icon={p.icon} />,
    line: about(p),
    about: about(p),
    meta: [p.id, modMeta(p)].filter(Boolean).join(" · "),
    state: stateOf(p.enabled),
    primary: {
      label: m(p.enabled ? "turnOff" : "enable"),
      run: () => void setModEnabled(model, p, reload).catch(() => {}),
    },
    others: [
      { label: m("remove"), danger: true, run: () => askRemove(model, p, reload) },
      ...(widgetCount(p) > 0 ? [{ label: t("settings.widgets.dialog"), run: () => openWidgets(model, p) }] : []),
    ],
  }))
  return (
    <>
      <div className={`flex flex-col gap-5 ${staleClass(stale)}`}>
        <ModGroups
          groups={[
            { label: mods?.length === 0 ? m("none") : undefined, rows: [github] },
            {
              label: t("settings.mods.builtIn"),
              rows: (builtin.mods ?? []).map((mod) => builtinDetail(builtin, mod)),
            },
            { label: m("installed"), rows: own },
            { label: t("rail.hidden.section"), rows: hidden },
          ]}
        />
      </div>
    </>
  )
}

export function PhoneMods(props: {
  model: AppModel
  title: string
  tab: "installed" | "market"
  lit: "installed" | "market" | null
  onTab: (tab: "installed" | "market") => void
  mods: readonly ModRow[] | undefined
  stale: boolean
  failed: boolean
  error?: string
  reload: () => void
  builtin: Builtin
  rootRef: Ref<HTMLDivElement>
}) {
  const { model, tab, mods, builtin, reload } = props
  return (
    <PhonePage
      title={props.title}
      note={m("about")}
      rootRef={props.rootRef}
      keep={`mods:${tab}`}
      sink
      foot={
        <div className={PHONE_FOOT_SWITCH} data-mods-switch>
          <PageTabs
            label={props.title}
            tabs={[
              { id: "market", label: m("tabMarket") },
              { id: "installed", label: m("tabInstalled") },
            ]}
            value={props.lit}
            onChange={props.onTab}
          />
        </div>
      }
    >
      <div key={tab} className="flex animate-blur-in flex-col gap-5 motion-reduce:animate-none">
        {tab === "market" ? (
          <PhoneMarket model={model} mods={mods} builtin={builtin} reload={reload} />
        ) : mods ? (
          <PhoneInstalled model={model} mods={mods} builtin={builtin} reload={reload} stale={props.stale} />
        ) : (
          <SectionPending failed={props.failed} error={props.error} onRetry={reload} />
        )}
      </div>
    </PhonePage>
  )
}
