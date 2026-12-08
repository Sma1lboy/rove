import { IconBrandGithub, IconBrandWechat, IconFeather, type Icon as TablerIcon } from "@tabler/icons-react"

export type ConnectorId = "lark" | "weixin" | "github"

export const CONN_ICON: Record<ConnectorId, TablerIcon> = {
  lark: IconFeather,
  weixin: IconBrandWechat,
  github: IconBrandGithub,
}
