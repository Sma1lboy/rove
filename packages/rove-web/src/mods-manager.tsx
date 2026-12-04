import { en as modsEn, zh as modsZh } from "@sma1lboy/rove-core/i18n/messages/mods.ts"
import { IconTrash } from "@tabler/icons-react"
import { type ReactNode, useState } from "react"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { usePageFocus, usePageKeys } from "./pages-kit.ts"
import {
  InstallForm,
  type PluginRow,
  askInstall,
  askRemove,
  setPluginEnabled,
  useBuiltinMods,
} from "./settings-plugins.tsx"
import { SectionPending, useSectionReply } from "./settings-rows.tsx"
import { page } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { codeText } from "./ui/code-text.tsx"
import {
  MODS_MANAGER,
  MOD_CARD,
  MOD_CARD_BODY,
  MOD_CARD_DESC,
  MOD_CARD_FOOT,
  MOD_CARD_HEAD,
  MOD_CARD_ICON,
  MOD_CARD_MARK,
  MOD_CARD_META,
  MOD_CARD_NAME,
  MOD_CARD_TEXT,
  MOD_GRID,
  MOD_GROUP,
  MOD_GROUP_LABEL,
  MOD_INSTALL_BAR,
  MOD_INSTALL_TEXT,
} from "./ui/mods.ts"
import { PAGE_SCROLL, PAGE_TITLE, PG_TOP } from "./ui/page.ts"
import { SETTINGS_STATUS } from "./ui/settings.ts"
import { Switch } from "./ui/switch.tsx"
import { Tabs } from "./ui/tabs.tsx"

function monogram(name: string): string {
  const words = name.split(/[\s._-]+/).filter(Boolean)
  const tail = name.includes(".") && !name.includes(" ") ? words.slice(-1) : words
  return tail
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("")
}

function ModCard(props: {
  name: string
  meta: string
  description: string
  icon?: string
  on?: boolean
  onFlip?: () => void
  foot: ReactNode
}) {
  return (
    <article className={MOD_CARD}>
      <div className={MOD_CARD_HEAD}>
        {props.icon ? (
          <img className={MOD_CARD_ICON} src={props.icon} alt="" />
        ) : (
          <span className={MOD_CARD_MARK} aria-hidden="true">
            {monogram(props.name)}
          </span>
        )}
        <div className={MOD_CARD_TEXT}>
          <span className={MOD_CARD_NAME} title={props.name}>
            {props.name}
          </span>
          <span className={MOD_CARD_META} title={props.meta}>
            {props.meta}
          </span>
        </div>
        {props.onFlip && <Switch on={props.on === true} aria-label={props.name} onClick={props.onFlip} />}
      </div>
      <div className={MOD_CARD_BODY}>
        <p className={MOD_CARD_DESC} title={props.description}>
          {codeText(props.description)}
        </p>
      </div>
      <div className={MOD_CARD_FOOT}>{props.foot}</div>
    </article>
  )
}

function pluginMeta(p: PluginRow): string {
  return [
    p.version ? `v${p.version}` : null,
    p.linked ? t("settings.plugins.linked") : null,
    p.platformOk === false ? t("settings.plugins.unsupportedPlatform") : null,
  ]
    .filter(Boolean)
    .join(" · ")
}

interface MarketRow {
  readonly ref: string
  readonly desc: string
  readonly stars: number | null
  readonly firstParty: boolean
  readonly installed: boolean
}

function Market({ model, onDone }: { model: AppModel; onDone: () => void }) {
  const { value, failed, reload } = useSectionReply<{ entries: MarketRow[]; offline: boolean }>(
    model.client,
    "plugins.market",
  )
  if (!value) return <SectionPending failed={failed} onRetry={reload} />
  return (
    <section className={MOD_GROUP}>
      {value.offline && <p className={MOD_GROUP_LABEL}>{t("mods.manage.offline")}</p>}
      <div className={MOD_GRID}>
        {value.entries.map((e) => (
          <ModCard
            key={e.ref}
            name={e.ref.split("/").slice(-1)[0] ?? e.ref}
            meta={e.ref}
            description={e.desc}
            foot={
              <>
                <span className={MOD_CARD_META}>
                  {e.firstParty ? t("mods.manage.byRove") : e.stars === null ? "" : `★ ${e.stars}`}
                </span>
                {e.installed ? (
                  <span className={MOD_CARD_META}>{t("mods.manage.installed")}</span>
                ) : (
                  <Button
                    variant="action"
                    onClick={() =>
                      askInstall(model, e.ref, () => {
                        reload()
                        onDone()
                      })
                    }
                  >
                    {t("mods.manage.install")}
                  </Button>
                )}
              </>
            }
          />
        ))}
      </div>
    </section>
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
  const [tab, setTab] = useState<"installed" | "market">("installed")
  const builtin = useBuiltinMods(model)
  const { value, failed, reload } = useSectionReply<{ plugins: PluginRow[] }>(model.client, "plugins.list")
  const plugins = value?.plugins
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
    <div className={`${PAGE_SCROLL} ${MODS_MANAGER}`} tabIndex={0} ref={root}>
      <div className={PG_TOP}>
        <h1 className={PAGE_TITLE}>{copy.title}</h1>
        <Tabs
          tabs={[
            { id: "installed", label: t("mods.manage.tabInstalled") },
            { id: "market", label: t("mods.manage.tabMarket") },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      {tab === "market" ? (
        <>
          <div className={MOD_INSTALL_BAR}>
            <div className={MOD_INSTALL_TEXT}>
              <span className={MOD_CARD_NAME}>{t("mods.manage.installLabel")}</span>
              <span className={MOD_CARD_DESC}>{t("mods.manage.installHint")}</span>
            </div>
            <InstallForm model={model} onDone={reload} />
          </div>
          <Market model={model} onDone={reload} />
        </>
      ) : (
        <>
          <section className={MOD_GROUP}>
            <h2 className={MOD_GROUP_LABEL}>{t("settings.plugins.registered")}</h2>
            {!plugins ? (
              <SectionPending failed={failed} onRetry={reload} />
            ) : plugins.length === 0 ? (
              <p className={SETTINGS_STATUS}>{t("settings.plugins.empty")}</p>
            ) : (
              <div className={MOD_GRID}>
                {plugins.map((p) => (
                  <ModCard
                    key={p.id}
                    name={p.name ?? p.id}
                    meta={pluginMeta(p)}
                    description={p.declares === null ? t("mods.manage.unreadable") : (p.description ?? "")}
                    icon={p.icon}
                    on={p.enabled}
                    onFlip={() => setPluginEnabled(model, p, reload)}
                    foot={
                      <>
                        <span className={MOD_CARD_META} title={p.id}>
                          {p.id}
                        </span>
                        <Button
                          variant="icon"
                          aria-label={t("mods.manage.removeTitle", { name: p.name ?? p.id })}
                          onClick={() => askRemove(model, p, reload)}
                        >
                          <IconTrash aria-hidden="true" />
                        </Button>
                      </>
                    }
                  />
                ))}
              </div>
            )}
          </section>
          {builtin.mods && builtin.mods.length > 0 && (
            <section className={MOD_GROUP}>
              <h2 className={MOD_GROUP_LABEL}>{t("settings.plugins.builtIn")}</h2>
              <div className={MOD_GRID}>
                {builtin.mods.map((mod) => (
                  <ModCard
                    key={mod.id}
                    name={mod.name}
                    meta={t("settings.plugins.builtIn")}
                    description={mod.description}
                    on={builtin.installed.has(mod.id)}
                    onFlip={() => builtin.flip(mod)}
                    foot={<span className={MOD_CARD_META}>{mod.id}</span>}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}
