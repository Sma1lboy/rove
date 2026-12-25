import { describeBot } from "@sma1lboy/rove-core/bots/home/describe.ts"
import { botTab } from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { createBackgroundPoller } from "@sma1lboy/rove-core/lib/node/process/background-poll.ts"
import { chatMovedAt } from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"

export interface BotAbout {
  readonly description: string
  readonly activeAt?: number
}

export const ALL_BOTS = "bots"
const NONE: ReadonlyMap<string, BotAbout> = new Map()
const text = (map: ReadonlyMap<string, BotAbout>): string => JSON.stringify([...map])

const poller = createBackgroundPoller<ReadonlyMap<string, BotAbout>>({
  initial: NONE,
  timeoutMs: 2_000,
  slowRetryMs: 30_000,
  minIntervalMs: 1_500,
  equals: (a, b) => text(a) === text(b),
  run: async () =>
    new Map(
      listBots().flatMap((bot): [string, BotAbout][] => {
        if (!bot.taskId) return []
        const activeAt = chatMovedAt(bot.taskId, botTab(bot.taskId))
        return [[bot.taskId, { description: describeBot(bot).description ?? "", ...(activeAt ? { activeAt } : {}) }]]
      }),
    ),
})

export const pollBots = (key: string): void => poller.poll(key)
export const resetBots = (): void => poller.reset()
export const botAbout = (taskId: string): BotAbout | undefined => poller.read(ALL_BOTS).get(taskId)
