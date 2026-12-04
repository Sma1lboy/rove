import {
  IconBox,
  IconBrandGithub,
  IconDeviceMobile,
  IconInbox,
  IconMessageCircle,
  type Icon as TablerIcon,
} from "@tabler/icons-react"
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
import { Button } from "./ui/button.tsx"
import {
  CONNECTORS_COLUMN,
  CONNECTORS_HINT,
  CONNECTOR_SECTION,
  CONNECTOR_TILE,
  CONNECTOR_TILES,
  CONNECTOR_TILE_HEAD,
  CONNECTOR_TILE_ICON,
  connectorTileState,
} from "./ui/connectors.ts"
import { PAGE_SCROLL, PAGE_TITLE, PG_TOP } from "./ui/page.ts"
import { SETTINGS_FLASH } from "./ui/settings.ts"

const FLASH_MS = 1800

const CARDS: readonly {
  id: "github" | "e2b" | "chat" | "phone" | "inbox"
  icon: TablerIcon
  name: () => string
  body: (model: AppModel) => ReactNode
}[] = [
  { id: "github", icon: IconBrandGithub, name: () => "GitHub", body: (m) => <GithubCard model={m} /> },
  { id: "e2b", icon: IconBox, name: () => "E2B", body: (m) => <E2bConnector model={m} /> },
  {
    id: "chat",
    icon: IconMessageCircle,
    name: () => t("settings.connectors.chat"),
    body: (m) => <ChatConnectors model={m} />,
  },
  {
    id: "phone",
    icon: IconDeviceMobile,
    name: () => t("settings.connectors.phone"),
    body: (m) => <PhoneConnector model={m} />,
  },
  {
    id: "inbox",
    icon: IconInbox,
    name: () => t("settings.connectors.inbox"),
    body: (m) => <InboxConnector model={m} />,
  },
]

export function ConnectorsView({ model }: { model: AppModel }) {
  const focus = useStore(connectorFocus)
  const state = useConnectors(model, null)
  const [inbox, setInbox] = useState<boolean | null>(null)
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
    const el = root.current?.querySelector<HTMLElement>(`[data-connector="${CSS.escape(focus)}"]`)
    connectorFocus.set(null)
    if (!el) return
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
    el.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" })
    el.dataset.settingFlash = "true"
    const timer = window.setTimeout(() => delete el.dataset.settingFlash, FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [focus])

  return (
    <div className={PAGE_SCROLL} ref={root}>
      <div className={CONNECTORS_COLUMN}>
        <div className={PG_TOP}>
          <h1 className={PAGE_TITLE}>{t("settings.sections.connectors")}</h1>
        </div>
        <p className={CONNECTORS_HINT}>{t("settings.pages.connectors")}</p>
        <nav className={CONNECTOR_TILES}>
          {CARDS.map((card) => {
            const on = card.id === "inbox" ? inbox : (state?.[card.id] ?? null)
            return (
              <Button
                key={card.id}
                variant="card"
                className={CONNECTOR_TILE}
                onClick={() => connectorFocus.set(card.id)}
              >
                <span className={CONNECTOR_TILE_HEAD}>
                  <card.icon className={CONNECTOR_TILE_ICON} aria-hidden />
                  <span className="truncate">{card.name()}</span>
                </span>
                <span className={connectorTileState(on === true)}>
                  {on === null
                    ? "\u00a0"
                    : t(on ? "settings.connectors.connected" : "settings.connectors.notConnected")}
                </span>
              </Button>
            )
          })}
        </nav>
        {CARDS.map((card) => (
          <section key={card.id} data-connector={card.id} className={`${CONNECTOR_SECTION} ${SETTINGS_FLASH}`}>
            {card.body(model)}
          </section>
        ))}
      </div>
    </div>
  )
}
