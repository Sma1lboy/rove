import { type ReactNode, useEffect, useRef, useState } from "react"
import { useConnectors } from "./connectors-status.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { requestRemembered } from "./remembered.ts"
import { ChatConnectors } from "./settings-chat-connectors.tsx"
import { GithubCard } from "./settings-connectors.tsx"
import { E2bConnector } from "./settings-e2b-connector.tsx"
import { InboxConnector } from "./settings-inbox-connector.tsx"
import { PhoneConnector } from "./settings-phone-connector.tsx"
import { useStore } from "./store.ts"
import { connectorFocus } from "./ui.ts"
import { CONNECTORS_COLUMN, CONNECTORS_HINT, CONNECTORS_TABS, CONNECTOR_SECTION } from "./ui/connectors.ts"
import { PAGE_SCROLL, PAGE_TITLE, PG_TOP } from "./ui/page.ts"
import { SETTINGS_FLASH } from "./ui/settings.ts"
import { Tabs } from "./ui/tabs.tsx"

const FLASH_MS = 1800

type ConnectorId = "github" | "e2b" | "chat" | "phone" | "inbox"
type GroupId = "accounts" | "messaging" | "devices"

const GROUPS: readonly { id: GroupId; items: readonly ConnectorId[] }[] = [
  { id: "accounts", items: ["github", "e2b"] },
  { id: "messaging", items: ["chat", "inbox"] },
  { id: "devices", items: ["phone"] },
]

const BODY: Readonly<Partial<Record<ConnectorId, (model: AppModel) => ReactNode>>> = {
  github: (m) => <GithubCard model={m} beside={<E2bConnector model={m} />} />,
  chat: (m) => <ChatConnectors model={m} />,
  phone: (m) => <PhoneConnector model={m} />,
  inbox: (m) => <InboxConnector model={m} />,
}

const groupOf = (id: string): GroupId | undefined => GROUPS.find((g) => g.items.some((item) => item === id))?.id

export function ConnectorsView({ model }: { model: AppModel }) {
  const focus = useStore(connectorFocus)
  const state = useConnectors(model, null)
  const [inbox, setInbox] = useState<boolean | null>(null)
  const [group, setGroup] = useState<GroupId>(() => (focus && groupOf(focus)) || "accounts")
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    requestRemembered<{ tokens: readonly unknown[] }>(model.client, "inbox.status").then(
      (reply) => live && setInbox(reply.tokens.length > 0),
      () => {},
    )
    return () => {
      live = false
    }
  }, [model.client])

  useEffect(() => {
    if (!focus) return
    const target = groupOf(focus)
    if (target && target !== group) return setGroup(target)
    const el = root.current?.querySelector<HTMLElement>(`[data-connector~="${CSS.escape(focus)}"]`)
    connectorFocus.set(null)
    if (!el) return
    el.scrollIntoView({ block: "nearest" })
    el.dataset.settingFlash = "true"
    const timer = window.setTimeout(() => delete el.dataset.settingFlash, FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [focus, group])

  const on = (id: ConnectorId) => (id === "inbox" ? inbox : (state?.[id] ?? null))
  const tabs = GROUPS.map((g) => {
    const live = g.items.filter((id) => on(id) === true).length
    const known = g.items.every((id) => on(id) !== null)
    const name = t(`settings.connectors.group.${g.id}`)
    return { id: g.id, label: known ? `${name} ${live}/${g.items.length}` : name }
  })

  return (
    <div className={PAGE_SCROLL} ref={root}>
      <div className={CONNECTORS_COLUMN}>
        <div className={PG_TOP}>
          <h1 className={PAGE_TITLE}>{t("settings.sections.connectors")}</h1>
        </div>
        <p className={CONNECTORS_HINT}>{t("settings.pages.connectors")}</p>
        <Tabs tabs={tabs} value={group} onChange={setGroup} className={CONNECTORS_TABS} />
        {GROUPS.find((g) => g.id === group)?.items.map((id) => {
          const body = BODY[id]
          return (
            body && (
              <section
                key={id}
                data-connector={id === "github" ? "github e2b" : id}
                className={`${CONNECTOR_SECTION} ${SETTINGS_FLASH}`}
              >
                {body(model)}
              </section>
            )
          )
        })}
      </div>
    </div>
  )
}
