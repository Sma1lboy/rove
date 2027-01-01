import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { SETTINGS_FLASH } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { useLastReply } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { ChatConnector, ChatMark, type ChatStatus } from "../settings/settings-chat-connectors.tsx"
import { GithubCard, GithubMark, MachinesConnector } from "../settings/settings-connectors.tsx"
import { E2bConnector, type E2bStatus } from "../settings/settings-e2b-connector.tsx"
import { InboxConnector } from "../settings/settings-inbox-connector.tsx"
import { McpConnector } from "../settings/settings-mcp-connector.tsx"
import { PhoneConnector } from "../settings/settings-phone-connector.tsx"
import { openPage } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { connectorFocus } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { PickGroup, PickRow, Showcase } from "../ui/pages/showcase.tsx"
import { Page } from "../ui/shell/page-frame.tsx"
import { PG_SUB } from "../ui/shell/page.ts"
import { chatHealth } from "./chat-health.ts"
import { connectorExample } from "./connector-examples.tsx"
import { CONNECTOR_ROWS, type ConnectorRow, connectorOf, firstConnector, groupConnectors } from "./connector-groups.ts"
import type { Probe } from "./connectors-github.ts"
import { readConnectors } from "./connectors-status.ts"
import { DaytonaConnector, type DaytonaStatus } from "./daytona-connector.tsx"

const FLASH_MS = 1800
const PLACE_BY_MS = 1500
const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

const BODY: Readonly<Record<ConnectorRow, (model: AppModel, example: ReactNode) => ReactNode>> = {
  github: (m, example) => <GithubCard model={m} example={example} />,
  phone: (m, example) => <PhoneConnector model={m} example={example} />,
  lark: (m, example) => <ChatConnector model={m} id="lark" example={example} />,
  weixin: (m, example) => <ChatConnector model={m} id="weixin" example={example} />,
  e2b: (m, example) => <E2bConnector model={m} example={example} />,
  daytona: (m, example) => <DaytonaConnector model={m} example={example} />,
  machines: (m, example) => <MachinesConnector model={m} example={example} />,
  inbox: (m, example) => <InboxConnector model={m} example={example} />,
  mcp: (m, example) => <McpConnector model={m} example={example} />,
}

const MARK: Readonly<Record<ConnectorRow, () => ReactNode>> = {
  github: () => <GithubMark className="size-5.5" />,
  phone: () => <Icon name="device-mobile" size="lg" />,
  lark: () => <ChatMark id="lark" className="size-5.5" />,
  weixin: () => <ChatMark id="weixin" className="size-5.5" />,
  e2b: () => <Icon name="cloud-computing" size="lg" />,
  daytona: () => <Icon name="cloud-computing" size="lg" />,
  machines: () => <Icon name="device-desktop" size="lg" />,
  inbox: () => <Icon name="inbox" size="lg" />,
  mcp: () => <Icon name="plug-connected" size="lg" />,
}

const TITLE: Readonly<Record<ConnectorRow, () => string>> = {
  github: () => "GitHub",
  phone: () => c("phone"),
  lark: () => c("larkName"),
  weixin: () => c("weixinName"),
  e2b: () => c("e2bTitle"),
  daytona: () => c("daytonaTitle"),
  machines: () => c("machines"),
  inbox: () => c("inboxTitle"),
  mcp: () => c("mcpTitle"),
}

type Label = { readonly text: string; readonly warn?: boolean }

function useRows(model: AppModel) {
  const { client } = model
  const [checked, setChecked] = useState(false)
  const [late, setLate] = useState(false)
  const open = useStore(client.conn).state === "open"
  useEffect(() => {
    let live = true
    if (open) void readConnectors(model).then(() => live && setChecked(true))
    const timer = open ? window.setTimeout(() => setLate(true), PLACE_BY_MS) : undefined
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [model, open])
  const github = useLastReply<Probe>(client, "github.status", {})?.status
  const phones = useLastReply<{ phones: readonly unknown[] }>(client, "phone.list")?.phones
  const chats = useLastReply<{ connectors: readonly ChatStatus[] }>(client, "connectors.chat")?.connectors
  const e2b = useLastReply<E2bStatus>(client, "e2b.status")
  const daytona = useLastReply<DaytonaStatus>(client, "daytona.status")
  const on: Partial<Record<ConnectorRow, boolean | null>> = {
    github: github ? github.account !== null : null,
    phone: phones ? phones.length > 0 : null,
    e2b: e2b ? !!e2b.key : null,
    daytona: daytona ? !!daytona.key : null,
  }
  const known = checked || !!(chats && (late || (github && phones && e2b && daytona)))
  const label: Partial<Record<ConnectorRow, Label>> = {}
  let down: ConnectorRow | undefined
  if (github?.account) label.github = { text: `@${github.account}` }
  if (phones?.length) label.phone = { text: c("rowPaired", { count: phones.length }) }
  if (e2b?.key) label.e2b = { text: c("rowConnected") }
  if (daytona?.key) label.daytona = { text: c("rowConnected") }
  for (const id of ["lark", "weixin"] as const) {
    const chat = chats?.find((one) => one.id === id)
    on[id] = chat ? chat.connected : null
    const health = chatHealth(chat)
    if (health?.down) {
      label[id] = { text: t("rail.connectorCue"), warn: true }
      down ??= id
    } else if (chat?.connected)
      label[id] = chat.botTaskId ? { text: chat.botName ?? c("rowConnected") } : { text: c("rowNoBot"), warn: true }
  }
  const rows = CONNECTOR_ROWS.filter(
    (id) => !chats || (id !== "lark" && id !== "weixin") || chats.some((one) => one.id === id),
  )
  return { rows, on, label, down, checked, known }
}

function Tip({ id, on, pick }: { id: ConnectorRow; on: boolean; pick: (id: ConnectorRow) => void }) {
  const chat = id === "lark" || id === "weixin"
  if (chat ? on : id !== "github") return null
  return (
    <p className={`${PG_SUB} flex flex-wrap items-center gap-x-2 gap-y-1`}>
      <Icon name={chat ? "robot" : "device-desktop"} />
      {c(chat ? "tipBots" : "tipMachines")}
      <Button variant="link" onClick={() => (chat ? openPage("bots") : pick("machines"))}>
        {c(chat ? "tipBotsGo" : "tipMachinesGo")}
      </Button>
    </p>
  )
}

export function ConnectorsView({ model }: { model: AppModel }) {
  const focus = useStore(connectorFocus)
  const root = useRef<HTMLDivElement>(null)
  const { rows, on, label, down, checked, known } = useRows(model)
  const [picked, setPicked] = useState<ConnectorRow | undefined>(() => (focus ? connectorOf(focus) : undefined))
  const [placed, setPlaced] = useState<ReturnType<typeof groupConnectors> | null>(null)
  if (known && !placed) setPlaced(groupConnectors(rows, on))
  const first = down ?? firstConnector(on)
  if (checked && !picked) setPicked(first)
  const wanted = picked ?? first
  const shown = rows.includes(wanted) ? wanted : "github"

  useEffect(() => {
    if (!focus) return
    connectorFocus.set(null)
    const target = connectorOf(focus)
    if (target) setPicked(target)
    const timer = window.setTimeout(() => {
      const el = root.current?.querySelector<HTMLElement>("[data-connector]")
      if (!el) return
      el.dataset.settingFlash = "true"
      window.setTimeout(() => delete el.dataset.settingFlash, FLASH_MS)
    })
    return () => window.clearTimeout(timer)
  }, [focus])

  const body = (
    <Showcase
      shown={shown}
      picker={
        placed?.map((group) => (
          <PickGroup key={group.id} label={c(`group.${group.id}`)}>
            {group.items.map((id) => (
              <PickRow
                key={id}
                id={id}
                mark={MARK[id]()}
                title={TITLE[id]()}
                note={c(`rowNote.${id}`)}
                state={label[id]}
                on={id === shown}
                onPick={() => setPicked(id)}
              />
            ))}
          </PickGroup>
        )) ?? <Pending rows={rows.length} row="h-13" />
      }
    >
      <div data-connector={shown} className={SETTINGS_FLASH}>
        {BODY[shown](model, connectorExample(shown))}
      </div>
      <Tip id={shown} on={on[shown] === true} pick={setPicked} />
    </Showcase>
  )

  return (
    <Page title={t("settings.sections.connectors")} note={t("settings.pages.connectors")} rootRef={root}>
      {body}
    </Page>
  )
}
