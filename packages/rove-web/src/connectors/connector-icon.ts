import type { IconName } from "../ui/icon.tsx"

export type ConnectorId = "lark" | "weixin" | "github"

export const CONN_ICON: Record<ConnectorId, IconName> = {
  lark: "feather",
  weixin: "brand-wechat",
  github: "brand-github",
}
