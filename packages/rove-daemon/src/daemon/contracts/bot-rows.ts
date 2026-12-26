export const BOT_CHAT_CONNECTOR = "bot-chat"

export const runsBot = (connector: string | null | undefined): boolean =>
  connector === "bot" || connector === BOT_CHAT_CONNECTOR
