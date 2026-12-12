import { ensureBotSession } from "../bots/session.ts"
import { BOT_CONNECTOR, BOT_QUIET, ROVE_BOT, getBot, listBots } from "../bots/store.ts"
import type { DaemonRpc } from "../client/daemon-session.ts"

type Rpc = Pick<DaemonRpc, "request">

export const BOT_TAB = "tab-1"

export const NO_BOT_REPLY =
  "This chat is not connected to a bot, so nobody read your message. Open Rove, pick a bot and connect this chat in its panel."

export const noBotNotice = (name: string): string =>
  `${name} is not connected to a bot: a message was not answered. Pick a bot in Connectors.`

export const sentFromHint = (name: string): string => `(Sent from ${name}. What you write here does not reach ${name}:`

const SENT_FROM = /\n\n\(Sent from ([^.\n]+)\. What you write here does not reach \1:[\s\S]*\)\s*$/

export const withoutSentFrom = (text: string): string =>
  text.replace(SENT_FROM, (_, name: string) => `\n\x1b[2m(sent from ${name})\x1b[0m`)

export const quietAfterReplyHint = (name: string): string =>
  `Once that succeeds, Rove already shows what you sent as your reply here: do not repeat or confirm it — end your turn with exactly ${BOT_QUIET} and nothing else, unless sending failed or you have something else for the owner in Rove that was not sent to ${name}.`

export async function botSession(client: Rpc, botId: string | null | undefined): Promise<string | null> {
  const bot = botId ? getBot(botId) : null
  return bot ? await ensureBotSession(client, bot) : null
}

export async function adoptLegacyConnector(client: Rpc, connector: string, heldBy?: string): Promise<string | null> {
  const bots = listBots()
  const tidy = async (): Promise<void> => {
    const { tasks } = await client.request<{ tasks: { id: string; connector?: string; archived?: boolean }[] }>(
      "task.list",
    )
    for (const task of tasks) {
      if (task.connector !== connector || task.archived) continue
      if (bots.some((bot) => bot.taskId === task.id))
        await client.request("task.connector", { taskId: task.id, connector: BOT_CONNECTOR })
      else await client.request("task.archive", { taskId: task.id, archived: true, force: true })
    }
  }
  await tidy().catch(() => {})
  return bots.find((bot) => heldBy && bot.taskId === heldBy)?.id ?? (getBot(ROVE_BOT) ? ROVE_BOT : null)
}
