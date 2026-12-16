import { registerChatConnectors } from "@sma1lboy/rove-core/connectors/registry.ts"

registerChatConnectors({
  weixin: async () => (await import("rove-weixin")).default,
  lark: async () => (await import("rove-lark")).default,
})

export {
  type ChatConnectorLoader,
  chatConnectorStatuses,
  connectChatConnector,
  disconnectChatConnector,
  hasChatConnector,
  listChatConnectors,
  loadChatConnector,
  registerChatConnector,
  registerChatConnectors,
  runConnectorCli,
  startChatConnectors,
  updateChatConnector,
} from "@sma1lboy/rove-core/connectors/registry.ts"
