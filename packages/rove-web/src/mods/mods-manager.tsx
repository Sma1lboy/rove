import { en as modsEn, zh as modsZh } from "@sma1lboy/rove-core/i18n/messages/mods.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { showInRail } from "../rail/rail-hidden.ts"
import { type ModRow, askRemove, setModEnabled, useBuiltinMods } from "../settings/settings-mods.tsx"
import { useNarrow } from "../shell/layout.ts"
import { page } from "../ui.ts"
import { MoreButton } from "../ui/controls/more-button.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { MOD_GRID, MOD_GROUP, MOD_GROUP_LABEL } from "../ui/pages/mods.ts"
import { bentoCardClass } from "../ui/pages/settings.ts"

import { Page, PageTabs } from "../ui/shell/page-frame.tsx"
import { PG_LIST, PG_ROW_LINE, PG_SUB, pgRowClass, pgRowNameClass } from "../ui/shell/page.ts"
import { about, modMeta, openWidgets, widgetCount } from "./mod-facts.tsx"
import {
  BUILTIN_GLYPH,
  type Featured,
  InstallFromGithub,
  ModCard,
  ModMark,
  ModMarket,
  builtinAbout,
  builtinName,
  hasFlow,
} from "./mod-market.tsx"
import { PhoneMods } from "./mods-phone.tsx"
import { useHiddenPages } from "./pages-host.tsx"
import { usePageFocus, usePageKeys } from "./pages-kit.ts"

interface InstalledProps {
  readonly model: AppModel
  readonly mods: readonly ModRow[]
  readonly stale: boolean
  readonly builtin: ReturnType<typeof useBuiltinMods>
  readonly reload: () => void
}

function HiddenPages({ model }: { model: AppModel }) {
  const pages = useHiddenPages(model)
  if (pages.length === 0) return null
  return (
    <section className={MOD_GROUP} data-rail-hidden="">
      <h2 className={MOD_GROUP_LABEL}>{t("rail.hidden.section")}</h2>
      <div className={PG_LIST}>
        {pages.map((link) => (
          <div key={link.id} className={pgRowClass(false)} data-hidden-page={link.id}>
            <span className={PG_ROW_LINE}>
              {link.mark?.("md") ?? <Icon name={link.icon} size="md" />}
              <Button variant="row" className={`${pgRowNameClass(false)} text-left`} onClick={link.onOpen}>
                {link.label}
              </Button>
              <Button variant="link" onClick={() => showInRail(link.id)}>
                {t("rail.hidden.show")}
              </Button>
            </span>
          </div>
        ))}
      </div>
    </section>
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
                  onFlip={(enabled) => setModEnabled(model, p, reload, enabled)}
                  action={
                    <MoreButton
                      label={t("mods.manage.more", { name })}
                      items={[
                        ...(widgetCount(p) > 0
                          ? [{ label: t("settings.widgets.dialog"), run: () => openWidgets(model, p) }]
                          : []),
                        { label: t("mods.manage.remove"), danger: true, run: () => askRemove(model, p, reload) },
                      ]}
                    />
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
                name={builtinName(mod)}
                meta={t("settings.mods.builtIn")}
                description={builtinAbout(mod)}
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
  const lit = chosen ?? (mods || failed ? tab : null)
  const phone = useNarrow()
  const feature = (id: Featured) => {
    setTab("market")
    setFeatured(id)
    root.current?.querySelector("h1")?.scrollIntoView({ block: "end" })
  }
  const tabs = (
    <PageTabs
      label={copy.title}
      tabs={[
        { id: "market", label: t("mods.manage.tabMarket") },
        { id: "installed", label: t("mods.manage.tabInstalled") },
      ]}
      value={lit}
      onChange={setTab}
    />
  )
  if (phone)
    return (
      <PhoneMods
        model={model}
        title={copy.title}
        tab={tab}
        lit={lit}
        onTab={setTab}
        mods={mods}
        stale={stale}
        failed={failed}
        error={error}
        reload={reload}
        builtin={builtin}
        rootRef={root}
      />
    )
  const body =
    tab === "market" ? (
      <ModMarket model={model} mods={mods} builtin={builtin} featured={featured} onFeature={feature} onDone={reload} />
    ) : !mods ? (
      <SectionPending failed={failed} error={error} onRetry={reload} />
    ) : (
      <>
        {mods.length === 0 && <p className={PG_SUB}>{t("mods.manage.none")}</p>}
        <HiddenPages model={model} />
        <Installed model={model} mods={mods} stale={stale} builtin={builtin} reload={reload} />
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
  return (
    <Page title={copy.title} note={t("mods.manage.about")} tools={tabs} rootRef={root}>
      <div key={tab} className="flex flex-col gap-5 narrow:gap-4 animate-blur-in motion-reduce:animate-none">
        {body}
      </div>
    </Page>
  )
}
