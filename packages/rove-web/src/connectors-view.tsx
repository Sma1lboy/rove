import { type ReactNode, useEffect, useRef, useState } from "react"
import { t } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { ChatConnectors } from "./settings-chat-connectors.tsx"
import { GithubCard, MachinesConnector } from "./settings-connectors.tsx"
import { E2bConnector } from "./settings-e2b-connector.tsx"
import { InboxConnector } from "./settings-inbox-connector.tsx"
import { McpConnector } from "./settings-mcp-connector.tsx"
import { PhoneConnector } from "./settings-phone-connector.tsx"
import { useStore } from "./store.ts"
import { connectorFocus } from "./ui.ts"
import {
  CONNECTORS_COLUMN,
  CONNECTORS_HINT,
  CONNECTORS_TABS,
  CONNECTOR_SECTION,
  connectorStackClass,
} from "./ui/connectors.ts"
import { PAGE_SCROLL, PAGE_TITLE, PG_TOP } from "./ui/page.ts"
import { PhonePage } from "./ui/phone.tsx"
import { SETTINGS_FLASH } from "./ui/settings.ts"
import { Tabs } from "./ui/tabs.tsx"

const FLASH_MS = 1800

type ConnectorId = "github" | "e2b" | "chat" | "phone" | "inbox" | "mcp" | "machines"
type GroupId = "accounts" | "messaging" | "devices"

const GROUPS: readonly { id: GroupId; items: readonly ConnectorId[] }[] = [
  { id: "accounts", items: ["github", "e2b"] },
  { id: "messaging", items: ["chat", "inbox", "mcp"] },
  { id: "devices", items: ["machines", "phone"] },
]

const BODY: Readonly<Record<ConnectorId, (model: AppModel) => ReactNode>> = {
  github: (m) => <GithubCard model={m} />,
  e2b: (m) => <E2bConnector model={m} />,
  chat: (m) => <ChatConnectors model={m} />,
  phone: (m) => <PhoneConnector model={m} />,
  machines: (m) => <MachinesConnector model={m} />,
  inbox: (m) => <InboxConnector model={m} />,
  mcp: (m) => <McpConnector model={m} />,
}

const groupOf = (id: string): GroupId | undefined => GROUPS.find((g) => g.items.some((item) => item === id))?.id

export function ConnectorsView({ model }: { model: AppModel }) {
  const narrow = useNarrow()
  const focus = useStore(connectorFocus)
  const [group, setGroup] = useState<GroupId>(() => (focus && groupOf(focus)) || "accounts")
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!focus) return
    const target = groupOf(focus)
    if (target && target !== group) return setGroup(target)
    const el = root.current?.querySelector<HTMLElement>(`[data-connector="${CSS.escape(focus)}"]`)
    connectorFocus.set(null)
    if (!el) return
    el.scrollIntoView({ block: "nearest" })
    el.dataset.settingFlash = "true"
    const timer = window.setTimeout(() => delete el.dataset.settingFlash, FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [focus, group])

  const tabs = GROUPS.map((g) => ({ id: g.id, label: t(`settings.connectors.group.${g.id}`) }))
  const items = GROUPS.find((g) => g.id === group)?.items ?? []
  const sections = items.map((id) => (
    <section key={id} data-connector={id} className={`${CONNECTOR_SECTION} ${SETTINGS_FLASH}`}>
      {BODY[id](model)}
    </section>
  ))

  if (narrow) {
    return (
      <PhonePage title={t("settings.sections.connectors")} note={t("settings.pages.connectors")} rootRef={root}>
        <Tabs
          full
          tabs={tabs}
          value={group}
          onChange={setGroup}
          label={t("settings.sections.connectors")}
          panelClassName="flex flex-col gap-5"
        >
          {sections}
        </Tabs>
      </PhonePage>
    )
  }

  return (
    <div className={PAGE_SCROLL} ref={root}>
      <div className={CONNECTORS_COLUMN}>
        <div className={PG_TOP}>
          <h1 className={PAGE_TITLE}>{t("settings.sections.connectors")}</h1>
        </div>
        <p className={CONNECTORS_HINT}>{t("settings.pages.connectors")}</p>
        <Tabs
          boxed
          tabs={tabs}
          value={group}
          onChange={setGroup}
          className={CONNECTORS_TABS}
          label={t("settings.sections.connectors")}
          panelClassName={connectorStackClass(group === "accounts")}
        >
          {sections}
        </Tabs>
      </div>
    </div>
  )
}
