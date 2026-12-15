import { en as modsEn, zh as modsZh } from "@sma1lboy/rove-core/i18n/messages/mods.ts"
import { IconTrash } from "@tabler/icons-react"
import { type ReactNode, useState } from "react"
import { t, useLocale } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { usePageFocus, usePageKeys } from "./pages-kit.ts"
import { useRemembered } from "./remembered.ts"
import { InstallForm, type ModRow, askInstall, askRemove, setModEnabled, useBuiltinMods } from "./settings-mods.tsx"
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
import { PHONE_ROW, PhoneGroup, PhonePage } from "./ui/phone.tsx"
import { SETTINGS_STATUS } from "./ui/settings.ts"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "./ui/sheet.tsx"
import { SectionPending } from "./ui/stale.tsx"
import { Switch } from "./ui/switch.tsx"
import { Tabs } from "./ui/tabs.tsx"
import { TOOLBAR_HEIGHT } from "./ui/toolbar.ts"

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

function modMeta(p: ModRow): string {
  return [
    p.version ? `v${p.version}` : null,
    p.linked ? t("settings.mods.linked") : null,
    p.platformOk === false ? t("settings.mods.unsupportedPlatform") : null,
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

function Market({ model, onDone, phone }: { model: AppModel; onDone: () => void; phone?: (ref: string) => void }) {
  const { value, failed, error, reload } = useRemembered<{ entries: MarketRow[]; offline: boolean }>(
    model.client,
    "plugins.market",
    undefined,
  )
  if (!value) return <SectionPending failed={failed} error={error} onRetry={reload} />
  if (phone)
    return (
      <PhoneGroup label={value.offline ? t("mods.manage.offline") : t("mods.manage.tabMarket")} inset>
        {value.entries.map((e) => (
          <div key={e.ref} className="flex min-h-13 items-center gap-3 px-3 py-2">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={MOD_CARD_NAME}>{e.ref.split("/").slice(-1)[0] ?? e.ref}</span>
              <span className={MOD_CARD_DESC}>{e.desc}</span>
            </span>
            {e.installed ? (
              <span className={`flex-none ${MOD_CARD_META}`}>{t("mods.manage.installed")}</span>
            ) : (
              <Button onClick={() => phone(e.ref)}>{t("mods.manage.install")}</Button>
            )}
          </div>
        ))}
      </PhoneGroup>
    )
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

function PhoneModRow(props: {
  name: string
  meta: string
  icon?: string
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
      {props.icon ? (
        <img className={MOD_CARD_ICON} src={props.icon} alt="" />
      ) : (
        <span className={MOD_CARD_MARK} aria-hidden="true">
          {monogram(props.name)}
        </span>
      )}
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

function PhoneMods(props: {
  model: AppModel
  title: string
  mods: ModRow[] | undefined
  pending: ReactNode
  builtin: ReturnType<typeof useBuiltinMods>
  reload: () => void
  rootRef: ReturnType<typeof usePageFocus>
}) {
  const { model, mods, builtin, reload } = props
  const [adding, setAdding] = useState(false)
  const [shown, setShown] = useState<ModRow | null>(null)
  const about = (p: ModRow) => (p.declares === null ? t("mods.manage.unreadable") : (p.description ?? ""))
  return (
    <PhonePage
      title={props.title}
      primary={{ label: t("rail.addExtension"), onClick: () => setAdding(true) }}
      rootRef={props.rootRef}
    >
      {!mods
        ? props.pending
        : mods.length > 0 && (
            <PhoneGroup label={t("settings.mods.registered")}>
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
      {adding && (
        <Sheet label={t("rail.addExtension")} title={t("rail.addExtension")} onClose={() => setAdding(false)}>
          {(close) => (
            <div className={`${SHEET_LIST} gap-4 pb-4`} data-add-mod>
              <div className="flex flex-col gap-2 px-2">
                <p className="m-0 font-sans text-meta text-muted-foreground">{t("mods.manage.installHint")}</p>
                <InstallForm
                  model={model}
                  onDone={() => {
                    close()
                    reload()
                  }}
                />
              </div>
              <Market
                model={model}
                onDone={reload}
                phone={(ref) => {
                  close()
                  askInstall(model, ref, reload)
                }}
              />
            </div>
          )}
        </Sheet>
      )}
    </PhonePage>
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
  const { value, failed, error, reload } = useRemembered<{ plugins: ModRow[] }>(model.client, "plugins.list", undefined)
  const mods = value?.plugins
  const phone = useNarrow()
  if (phone)
    return (
      <PhoneMods
        model={model}
        title={copy.title}
        mods={mods}
        pending={<SectionPending failed={failed} error={error} onRetry={reload} />}
        builtin={builtin}
        reload={reload}
        rootRef={root}
      />
    )
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
    <div className={`${PAGE_SCROLL} ${MODS_MANAGER}`} tabIndex={0} ref={root}>
      <div className={`${PG_TOP} -mb-3`}>
        <h1 className={PAGE_TITLE}>{copy.title}</h1>
        <Tabs
          boxed
          className={TOOLBAR_HEIGHT}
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
            <h2 className={MOD_GROUP_LABEL}>{t("settings.mods.registered")}</h2>
            {!mods ? (
              <SectionPending failed={failed} error={error} onRetry={reload} />
            ) : mods.length === 0 ? (
              <p className={SETTINGS_STATUS}>{t("settings.mods.empty")}</p>
            ) : (
              <div className={MOD_GRID}>
                {mods.map((p) => (
                  <ModCard
                    key={p.id}
                    name={p.name ?? p.id}
                    meta={modMeta(p)}
                    description={p.declares === null ? t("mods.manage.unreadable") : (p.description ?? "")}
                    icon={p.icon}
                    on={p.enabled}
                    onFlip={() => setModEnabled(model, p, reload)}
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
              <h2 className={MOD_GROUP_LABEL}>{t("settings.mods.builtIn")}</h2>
              <div className={MOD_GRID}>
                {builtin.mods.map((mod) => (
                  <ModCard
                    key={mod.id}
                    name={mod.name}
                    meta={t("settings.mods.builtIn")}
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
