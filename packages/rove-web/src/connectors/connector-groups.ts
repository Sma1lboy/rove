export const CONNECTOR_ROWS = [
  "github",
  "phone",
  "lark",
  "weixin",
  "e2b",
  "daytona",
  "machines",
  "inbox",
  "mcp",
] as const
export type ConnectorRow = (typeof CONNECTOR_ROWS)[number]
export type ConnectorGroup = "connected" | "start" | "next" | "more"

const START = 4
const NEXT = 2

export function groupConnectors(
  rows: readonly ConnectorRow[],
  on: Readonly<Partial<Record<ConnectorRow, boolean | null>>>,
): { readonly id: ConnectorGroup; readonly items: readonly ConnectorRow[] }[] {
  const connected = rows.filter((id) => on[id] === true)
  const lead = connected.length
    ? rows.filter((id) => on[id] === false).slice(0, NEXT)
    : rows.filter((id) => CONNECTOR_ROWS.indexOf(id) < START)
  const groups = [
    { id: "connected", items: connected },
    { id: connected.length ? "next" : "start", items: lead },
    { id: "more", items: rows.filter((id) => !connected.includes(id) && !lead.includes(id)) },
  ] as const
  return groups.filter((group) => group.items.length > 0)
}

export function firstConnector(on: Readonly<Partial<Record<ConnectorRow, boolean | null>>>): ConnectorRow {
  return on.github === true && on.phone === false ? "phone" : "github"
}

export const connectorOf = (focus: string): ConnectorRow | undefined =>
  focus === "chat" ? "lark" : CONNECTOR_ROWS.find((id) => id === focus)
