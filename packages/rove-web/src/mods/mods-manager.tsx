import { en as modsEn, zh as modsZh } from "@sma1lboy/rove-core/i18n/messages/mods.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PHONE_ROW, PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { TOOLBAR_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { type ModRow, askRemove, setModEnabled, useBuiltinMods } from "../settings/settings-mods.tsx"
import { useNarrow } from "../shell/layout.ts"
import { openSettings } from "../shell/lazy-views.tsx"
import { dialog, openMenu, page } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { MODS_MANAGER, MOD_CARD_META, MOD_GRID, MOD_GROUP, MOD_GROUP_LABEL } from "../ui/pages/mods.ts"
import { bentoCardClass } from "../ui/pages/settings.ts"
import { PhonePage } from "../ui/phone/phone.tsx"
import { PAGE_SCROLL, PAGE_TITLE, PG_SUB, PG_TOP } from "../ui/shell/page.ts"
import { hasIosWidgets } from "../widgets/widget-feed.ts"
import { WidgetsDialog } from "../widgets/widgets-section.tsx"
import {
  BUILTIN_GLYPH,
  type Featured,
  InstallFromGithub,
  ModCard,
  type ModGlyph,
  ModMark,
  ModMarket,
  hasFlow,
} from "./mod-market.tsx"
import { usePageFocus, usePageKeys } from "./pages-kit.ts"

function modMeta(p: ModRow): string {
  return [
    p.version ? `v${p.version}` : null,
    p.linked ? t("settings.mods.linked") : null,
    p.platformOk === false ? t("settings.mods.unsupportedPlatform") : null,
  ]
    .filter(Boolean)
    .join(" · ")
}

const widgetCount = (p: ModRow): number => (p.enabled && p.declares?.widgets) || 0

function openWidgets(model: AppModel, p: ModRow): void {
  if (hasIosWidgets()) openSettings(model, "widgets")
  else dialog.set(<WidgetsDialog client={model.client} modId={p.id} />)
}

const about = (p: ModRow): string => (p.declares === null ? t("mods.manage.unreadable") : (p.description ?? ""))

function PhoneModRow(props: {
  name: string
  meta: string
  icon?: string
  glyph?: ModGlyph
  on: boolean
  onFlip: () => void
  onOpen?: () => void
}) {
  const text = (
    <>
      <span className="w-full truncate font-sans text-body text-ink">{props.name}</span>
      <span className="w-full truncate font-sans text-meta text-muted-foreground">{props.meta}</span>
    </>
  )
  const TEXT = "flex min-h-11 min-w-0 flex-1 flex-col justify-center text-left"
  return (
    <div className={PHONE_ROW}>
      <ModMark name={props.name} icon={props.icon} glyph={props.glyph} />
      {props.onOpen ? (
        <Button
          variant="row"
          className={`${TEXT} cursor-pointer border-none bg-transparent p-0`}
          onClick={props.onOpen}
        >
          {text}
        </Button>
      ) : (
        <span className={TEXT}>{text}</span>
      )}
      <Switch on={props.on} aria-label={props.name} onClick={props.onFlip} />
    </div>
  )
}

interface InstalledProps {
  readonly model: AppModel
  readonly mods: readonly ModRow[]
  readonly stale: boolean
  readonly builtin: ReturnType<typeof useBuiltinMods>
  readonly reload: () => void
}

function PhoneInstalled({ model, mods, stale, builtin, reload }: InstalledProps) {
  const [shown, setShown] = useState<ModRow | null>(null)
  return (
    <div className={`flex flex-col gap-4 ${staleClass(stale)}`}>
      {mods.length > 0 && (
        <PhoneGroup label={t("mods.manage.installed")}>
          {mods.map((p) => (
            <PhoneModRow
              key={p.id}
              name={p.name ?? p.id}
              meta={[modMeta(p), about(p)].filter(Boolean).join(" · ")}
              icon={p.icon}
              on={p.enabled}
              onFlip={() => setModEnabled(model, p, reload)}
              onOpen={() => setShown(p)}
            />
          ))}
        </PhoneGroup>
      )}
      {builtin.mods && builtin.mods.length > 0 && (
        <PhoneGroup label={t("settings.mods.builtIn")}>
          {builtin.mods.map((mod) => (
            <PhoneModRow
              key={mod.id}
              name={mod.name}
              meta={mod.description}
              glyph={BUILTIN_GLYPH[mod.id]}
              on={builtin.installed.has(mod.id)}
              onFlip={() => builtin.flip(mod)}
            />
          ))}
        </PhoneGroup>
      )}
      {shown && (
        <Sheet label={shown.name ?? shown.id} title={shown.name ?? shown.id} onClose={() => setShown(null)}>
          {(close) => (
            <div className={SHEET_LIST}>
              <p className="m-0 px-2 pb-1 font-sans text-body text-muted-foreground">{codeText(about(shown))}</p>
              <p className={`m-0 px-2 pb-2 ${MOD_CARD_META}`}>
                {[shown.id, modMeta(shown)].filter(Boolean).join(" · ")}
              </p>
              <hr className={SHEET_SEP} />
              {widgetCount(shown) > 0 && (
                <SheetRow
                  onClick={() => {
                    close()
                    openWidgets(model, shown)
                  }}
                >
                  {t("settings.widgets.dialog")}
                </SheetRow>
              )}
              <SheetRow
                tone="danger"
                onClick={() => {
                  close()
                  askRemove(model, shown, reload)
                }}
              >
                {t("mods.manage.remove")}
              </SheetRow>
            </div>
          )}
        </Sheet>
      )}
    </div>
  )
}

function Installed({ model, mods, stale, builtin, reload }: InstalledProps) {
  return (
    <>
      {mods.length > 0 && (
        <section className={`${MOD_GROUP} ${staleClass(stale)}`}>
          <h2 className={MOD_GROUP_LABEL}>{t("mods.manage.installed")}</h2>
          <div className={MOD_GRID}>
            {mods.map((p) => {
              const name = p.name ?? p.id
              return (
                <ModCard
                  key={p.id}
                  name={name}
                  meta={modMeta(p)}
                  description={about(p)}
                  icon={p.icon}
                  on={p.enabled}
                  onFlip={() => setModEnabled(model, p, reload)}
                  action={
                    <Button
                      variant="icon"
                      aria-label={t("mods.manage.more", { name })}
                      title={t("mods.manage.more", { name })}
                      aria-haspopup="menu"
                      onClick={(e) =>
                        openMenu(e, [
                          ...(widgetCount(p) > 0
                            ? [{ label: t("settings.widgets.dialog"), run: () => openWidgets(model, p) }]
                            : []),
                          {
                            label: t("mods.manage.remove"),
                            danger: true,
                            run: () => askRemove(model, p, reload),
                          },
                        ])
                      }
                    >
                      <Icon name="more" />
                    </Button>
                  }
                />
              )
            })}
          </div>
        </section>
      )}
      {builtin.mods && builtin.mods.length > 0 && (
        <section className={MOD_GROUP}>
          <h2 className={MOD_GROUP_LABEL}>{t("settings.mods.builtIn")}</h2>
          <div className={MOD_GRID}>
            {builtin.mods.map((mod) => (
              <ModCard
                key={mod.id}
                name={mod.name}
                meta={t("settings.mods.builtIn")}
                description={mod.description}
                glyph={BUILTIN_GLYPH[mod.id]}
                on={builtin.installed.has(mod.id)}
                onFlip={() => builtin.flip(mod)}
              />
            ))}
          </div>
        </section>
      )}
    </>
  )
}

export function ModsManager({ model }: { model: AppModel }) {
  const copy = useLocale() === "zh" ? modsZh : modsEn
  const root = usePageFocus()
  usePageKeys((e) => {
    if (e.key !== "Escape" || e.target instanceof HTMLInputElement) return false
    page.set(null)
    return true
  })
  const [chosen, setTab] = useState<"installed" | "market" | null>(null)
  const [featured, setFeatured] = useState<Featured | null>(null)
  const builtin = useBuiltinMods(model)
  const { value, stale, failed, error, reload } = useRemembered<{ plugins: ModRow[] }>(
    model.client,
    "plugins.list",
    undefined,
  )
  const mods = value?.plugins
  const tab = chosen ?? (mods?.length === 0 ? "market" : "installed")
  const phone = useNarrow()
  const feature = (id: Featured) => {
    setTab("market")
    setFeatured(id)
    root.current?.querySelector("[data-mods-top]")?.scrollIntoView({ block: "end" })
  }
  const tabs = (
    <Tabs
      boxed={!phone}
      full={phone}
      className={phone ? "" : TOOLBAR_HEIGHT}
      label={copy.title}
      tabs={[
        { id: "market", label: t("mods.manage.tabMarket") },
        { id: "installed", label: t("mods.manage.tabInstalled") },
      ]}
      value={tab}
      onChange={setTab}
    />
  )
  const List = phone ? PhoneInstalled : Installed
  const body =
    tab === "market" ? (
      <ModMarket model={model} mods={mods} builtin={builtin} featured={featured} onFeature={feature} onDone={reload} />
    ) : !mods ? (
      <SectionPending failed={failed} error={error} onRetry={reload} />
    ) : (
      <>
        {mods.length === 0 && <p className={PG_SUB}>{t("mods.manage.none")}</p>}
        <List model={model} mods={mods} stale={stale} builtin={builtin} reload={reload} />
        {!hasFlow(mods) && (
          <div className={bentoCardClass()} data-try-mod="flow">
            <CardHead
              mark={<ModMark name="GitHub Flow" glyph="brand-github" />}
              name="GitHub Flow"
              note={t("mods.manage.flowTry")}
            >
              <Button onClick={() => feature("flow")}>{t("mods.manage.preview")}</Button>
            </CardHead>
          </div>
        )}
        <InstallFromGithub model={model} onDone={reload} />
      </>
    )
  if (phone)
    return (
      <PhonePage title={copy.title} note={t("mods.manage.about")} rootRef={root}>
        <span data-mods-top className="-mb-4" />
        {tabs}
        <div key={tab} className="@container flex flex-col gap-4 animate-blur-in motion-reduce:animate-none">
          {body}
        </div>
      </PhonePage>
    )
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
    <div className={PAGE_SCROLL} tabIndex={0} ref={root}>
      <div className={MODS_MANAGER}>
        <div data-mods-top>
          <div className={`${PG_TOP} items-center`}>
            <h1 className={PAGE_TITLE}>{copy.title}</h1>
            {tabs}
          </div>
          <p className={PG_SUB}>{t("mods.manage.about")}</p>
        </div>
        <div key={tab} className="flex flex-col gap-5 animate-blur-in motion-reduce:animate-none">
          {body}
        </div>
      </div>
    </div>
  )
}
