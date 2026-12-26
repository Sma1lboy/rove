import { botOfTask as seatOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { getBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { ConnectorHealthMap } from "@sma1lboy/rove-core/connectors/health.ts"
import {
  chatConnectorStatuses,
  connectChatConnector,
  disconnectChatConnector,
  registerChatConnectors,
  updateChatConnector,
} from "@sma1lboy/rove-core/connectors/registry.ts"
import { BridgeError, optStr, str } from "../transport/protocol.ts"
import type { OpTable } from "./types.ts"

const ensureBuiltInConnectors = () =>
  registerChatConnectors({
    weixin: async () => (await import("rove-weixin")).default,
    lark: async () => (await import("rove-lark")).default,
  })

function botOfTask(taskId: string): string {
  const bot = seatOfTask(taskId)
  if (!bot) throw new BridgeError("NOT_FOUND", `task ${taskId} is not a bot's session`)
  return bot.id
}

function allowOf(args: Readonly<Record<string, unknown>>): string[] | undefined {
  const allow = args.allow
  if (allow === undefined) return undefined
  if (!Array.isArray(allow) || !allow.every((id) => typeof id === "string")) {
    throw new BridgeError("BAD_ARGS", "allow must be a list of ids")
  }
  return allow
}

const inboxRpc = (name: string, wraps: string, destructive = false): OpTable[string] => ({
  kind: name === "inbox.status" || name === "inbox.message" || name === "inbox.logo" ? "read" : "write",
  destructive,
  wraps,
  run: (args, ctx) => ctx.api.rpc(name as Parameters<typeof ctx.api.rpc>[0], args),
})

const mcpRpc = (name: string, wraps: string, kind: "read" | "write", destructive = false): OpTable[string] => ({
  kind,
  destructive,
  wraps,
  run: (args, ctx) => ctx.api.rpc(name as Parameters<typeof ctx.api.rpc>[0], args),
})

export const connectorOps: OpTable = {
  "inbox.status": inboxRpc("inbox.status", "`rove inbox token list`: the address, tokens and recent deliveries"),
  "inbox.tokenAdd": inboxRpc("inbox.tokenAdd", "`rove inbox token add`: a new token, shown once"),
  "inbox.tokenBind": inboxRpc("inbox.tokenBind", "`rove inbox token bind|unbind`: where a channel's messages go"),
  "inbox.tokenIssue": inboxRpc("inbox.tokenIssue", "`rove inbox token issue <id>`: a new secret, shown once", true),
  "inbox.tokenEdit": inboxRpc(
    "inbox.tokenEdit",
    "`rove inbox token edit <id> [--name] [--icon]`: only the name or icon changes",
  ),
  "inbox.tokenWebhook": inboxRpc(
    "inbox.tokenWebhook",
    "`rove inbox token webhook <id> on|rotate|off`: a channel's webhook URL (and GitHub secret), shown once",
    true,
  ),
  "inbox.tokenRevoke": inboxRpc("inbox.tokenRevoke", "`rove inbox token revoke <id>`", true),
  "inbox.rotate": inboxRpc("inbox.rotate", "`rove inbox rotate`: new id and key, every old address stops", true),
  "inbox.logo": inboxRpc("inbox.logo", "a channel logo by its hash, as a PNG data URL"),
  "inbox.message": inboxRpc("inbox.message", "the text of an external event's row, by its task id"),
  "inbox.toAgent": inboxRpc("inbox.toAgent", "start an agent on an external event, in its own row"),
  "mcp.status": mcpRpc("mcp.status", "`rove mcp status`: opt-in local MCP server state", "read"),
  "mcp.configure": mcpRpc(
    "mcp.configure",
    "`rove mcp enable|disable`: toggle or configure local HTTP MCP server",
    "write",
  ),
  "mcp.token": mcpRpc("mcp.token", "`rove mcp token`: read the loopback HTTP MCP Bearer token", "read"),
  "mcp.rotateToken": mcpRpc(
    "mcp.rotateToken",
    "`rove mcp token --rotate`: rotate the loopback HTTP MCP Bearer token",
    "write",
    true,
  ),
  "connectors.chat": {
    kind: "read",
    destructive: false,
    wraps: "chatConnectorStatuses (each shipped chat connector: set up or not, and whether messages arrive)",
    run: async (_args, ctx) => {
      ensureBuiltInConnectors()
      const daemon = await ctx.api.rpc<{ connectors?: ConnectorHealthMap }>("daemon.status", {}).catch(() => null)
      return {
        connectors: (await chatConnectorStatuses(daemon?.connectors ?? null)).map((row) => {
          const bot = row.bot ? getBot(row.bot) : null
          return { ...row, ...(bot?.taskId ? { botTaskId: bot.taskId, botName: bot.name } : {}) }
        }),
      }
    },
  },
  "connectors.chatConnect": {
    kind: "write",
    destructive: false,
    wraps: "the connector's own connect, when it needs no terminal (`rove lark connect`); else the command to run",
    run: async (args) => {
      ensureBuiltInConnectors()
      return await connectChatConnector(str(args, "id"))
    },
  },
  "connectors.chatDisconnect": {
    kind: "write",
    destructive: true,
    wraps: "`rove weixin logout` / `rove lark disconnect`: the binding removed on this machine",
    run: async (args) => {
      ensureBuiltInConnectors()
      return { removed: await disconnectChatConnector(str(args, "id")) }
    },
  },
  "connectors.chatUpdate": {
    kind: "write",
    destructive: false,
    wraps:
      "`rove <id> allow|deny|tone`: allowed senders and the tone; `rove <id> bot <bot-id>|off`: the bot this chat app is the way in to (`botTaskId`: that bot's session, or null for none)",
    run: async (args) => {
      ensureBuiltInConnectors()
      const allow = allowOf(args)
      const tone = optStr(args, "tone")
      await updateChatConnector(str(args, "id"), {
        ...(allow ? { allow } : {}),
        ...(tone !== undefined ? { tone } : {}),
        ...(args.botTaskId === null ? { bot: null } : {}),
        ...(typeof args.botTaskId === "string" ? { bot: botOfTask(args.botTaskId) } : {}),
      })
      return {}
    },
  },
}
