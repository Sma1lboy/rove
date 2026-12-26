import type { ReactNode } from "react"
import { t } from "../i18n/index.ts"
import { Example, ExampleLine, Said, SampleChat } from "../ui/pages/showcase.tsx"
import type { ConnectorRow } from "./connector-groups.ts"

const x = (key: string): string => t(`settings.connectors.ex.${key}`)

function chat(): ReactNode {
  return <SampleChat ask={x("chatAsk")} by={t("bots.role_prs")} answer={x("chatAnswer")} />
}

const BODY: Readonly<Record<ConnectorRow, () => ReactNode>> = {
  github: () => (
    <>
      <ExampleLine icon="git-branch" title="fix/coupon-limit" note="storefront · main" />
      <ExampleLine
        icon="git-pull-request"
        title={x("githubPr")}
        note={x("githubFrom")}
        state={x("githubOpen")}
        tone="success"
      />
    </>
  ),
  phone: () => (
    <>
      <ExampleLine icon="inbox" title={x("phoneTask")} note={x("phoneAsk")} state={x("phoneWaiting")} tone="warning" />
      <Said>{x("phoneSay")}</Said>
    </>
  ),
  lark: chat,
  weixin: chat,
  e2b: () => (
    <>
      <ExampleLine icon="cloud-computing" title={x("e2bPlace")} note={x("e2bWhere")} />
      <ExampleLine icon="terminal" title={x("e2bTask")} note="storefront" state={x("e2bRunning")} tone="accent" />
    </>
  ),
  daytona: () => (
    <>
      <ExampleLine icon="cloud-computing" title={x("daytonaPlace")} note={x("daytonaWhere")} />
      <ExampleLine
        icon="terminal"
        title={x("daytonaTask")}
        note="storefront"
        state={x("daytonaRunning")}
        tone="accent"
      />
    </>
  ),
  machines: () => <ExampleLine icon="device-desktop" title={x("machine")} note="@demo-dev" state={x("machineSame")} />,
  inbox: () => <ExampleLine icon="inbox" title={x("inboxFrom")} note={x("inboxText")} state={x("inboxOnly")} />,
  mcp: () => <ExampleLine icon="plug" title={x("mcpCall")} note={x("mcpFrom")} state={x("mcpMode")} />,
}

export const connectorExample = (id: ConnectorRow): ReactNode => (
  <Example label={x(`${id}Label`)} note={t("bots.example")}>
    {BODY[id]()}
  </Example>
)
