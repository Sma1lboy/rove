import { readFileSync } from "node:fs"
import { readThread } from "@sma1lboy/rove-core/bots/group-store.ts"
import type { BotGroup, GroupMember } from "@sma1lboy/rove-core/bots/group.ts"
import { botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { type Seat, asOwnRename, asOwnWrite } from "@sma1lboy/rove-core/bots/home/file-news.ts"
import type { BotRecord } from "@sma1lboy/rove-core/bots/store.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { type Dispatcher, ownSession } from "../runtime/dispatcher.ts"
import { ApiError, type VerbContext } from "../verbs/types.ts"

export const selfDeps = {
  self: (ctx: VerbContext): Promise<Dispatcher | null> =>
    ctx.caller.cli ? ownSession(daemonOf(ctx)).catch(() => null) : Promise.resolve(null),
}

export interface GroupSelf {
  readonly group: BotGroup
  readonly me: GroupMember
  readonly trigger: number
}

function liveGroup(self: Dispatcher & { group: NonNullable<Dispatcher["group"]> }): GroupSelf {
  let group: BotGroup
  try {
    group = readThread(self.group.id).group
  } catch {
    throw new ApiError("this group no longer exists", "GROUP_GONE")
  }
  if (group.dissolved) throw new ApiError("this group was dissolved", "GROUP_GONE")
  const me = group.members.find((m) => m.taskId === self.taskId)
  if (!me) throw new ApiError("you are not a member of this group any more", "NOT_IN_GROUP")
  return { group, me, trigger: self.group.seq }
}

export async function groupSelf(ctx: VerbContext): Promise<GroupSelf> {
  const self = await selfDeps.self(ctx)
  if (!self?.group)
    throw new ApiError(
      "group tools work only from a bot's own group session; Rove checks the session this command runs in, not its flags or env",
      "NOT_IN_GROUP",
    )
  return liveGroup({ ...self, group: self.group })
}

export async function selfBot(ctx: VerbContext): Promise<BotRecord> {
  const self = await selfDeps.self(ctx)
  if (self?.group) liveGroup({ ...self, group: self.group })
  const bot = self && botOfTask(self.taskId)
  if (!bot || (self.group && bot.id !== self.group.botId))
    throw new ApiError(
      "memory tools work only from a bot's own session (its chat or one of its groups); Rove checks the session this command runs in",
      "NOT_A_BOT",
    )
  return bot
}

async function seatOf(ctx: VerbContext, botId: string): Promise<Seat | null> {
  const self = await selfDeps.self(ctx)
  return self?.tabId ? { botId, taskId: self.taskId, tabId: self.tabId } : null
}

export async function ownWrite<T>(ctx: VerbContext, botId: string, run: () => T): Promise<T> {
  const seat = await seatOf(ctx, botId)
  return seat ? asOwnWrite(seat, run) : run()
}

export async function ownRename(ctx: VerbContext, botId: string, run: () => Promise<void>): Promise<void> {
  const seat = await seatOf(ctx, botId)
  await (seat ? asOwnRename(seat, run) : run())
}

export function textOf(ctx: VerbContext, name = "text"): string {
  const inline = ctx.args.raw(name) || undefined
  const file = ctx.args.str(`${name}-file`)
  if ((inline === undefined) === (file === undefined))
    throw new ApiError(`pass exactly one of --${name} or --${name}-file`, "BAD_FLAG")
  if (inline !== undefined) return inline
  if (file === "-" && !ctx.caller.cli)
    throw new ApiError(`--${name}-file - reads stdin, which this caller cannot send`, "BAD_FLAG")
  try {
    return file === "-" ? readFileSync(0, "utf8") : ctx.args.readSent(ctx.args.path(`${name}-file`) ?? "")
  } catch (err) {
    throw new ApiError(`cannot read --${name}-file ${file}: ${errorMessage(err)}`, "BAD_FLAG")
  }
}

export const TEXT_FLAGS = [
  { name: "text", type: "string", placeholder: "TEXT", description: "The text inline." },
  {
    name: "text-file",
    type: "string",
    file: "sent",
    placeholder: "PATH",
    description: "Read the text from this file (`-` = stdin). Use it for text with quotes, backticks or $.",
  },
] as const
