import { appendMemory, editMemory, readMemory, replaceMemory } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { OPEN_TOPIC, noteOpen, parseAt, remind } from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { ApiError, type FlagSpec, type VerbContext, type VerbSpec } from "../verbs/types.ts"
import { TEXT_FLAGS, ownWrite, selfBot, textOf } from "./group-self.ts"

const TOPIC: FlagSpec = {
  name: "topic",
  type: "string",
  placeholder: "NAME",
  description: "Use memory/NAME.md instead of MEMORY.md (letters, digits, - and _).",
}

const inConversation = (text: string, taskId: string | undefined): string =>
  text.includes(`rove://session/${taskId}`)
    ? text
    : `${text.trimEnd()}; left in [another conversation](rove://session/${taskId})`

const guarded = <T>(run: () => T): T => {
  try {
    return run()
  } catch (err) {
    throw new ApiError(errorMessage(err), "BAD_MEMORY")
  }
}

async function read(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  return guarded(() => readMemory(bot.id, ctx.args.str("topic")))
}

async function add(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  const given = textOf(ctx)
  const open = ctx.args.str("topic") === OPEN_TOPIC
  const asked = ctx.args.bool("asked") === true
  const when = ctx.args.str("at")
  const text = open && bot.chat ? inConversation(given, bot.taskId) : given
  if (!open && (asked || when !== undefined)) throw new ApiError("--at and --asked go with --topic open", "BAD_FLAG")
  if (open) {
    const at = when === undefined ? undefined : parseAt(when)
    if (at === null) throw new ApiError('--at takes a local time like "2026-12-28 10:00"', "BAD_FLAG")
    const now = Date.now()
    const noted = guarded(() => editMemory(bot.id, OPEN_TOPIC, (old) => noteOpen(old, text, now, { at, asked })))
    await remind(daemonOf(ctx), getBot(bot.id) ?? bot, noted.text, asked ? undefined : (at ?? now + 60 * 60_000))
    return { added: true, path: noted.path, version: noted.version }
  }
  const res = await ownWrite(ctx, bot.id, () => guarded(() => appendMemory(bot.id, ctx.args.str("topic"), text)))
  return { added: res.added, path: res.path, version: res.version }
}

async function save(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  const text = textOf(ctx)
  const res = await ownWrite(ctx, bot.id, () =>
    guarded(() => replaceMemory(bot.id, ctx.args.str("topic"), text, ctx.args.require("expect"))),
  )
  if (res.replaced && ctx.args.str("topic") === OPEN_TOPIC) await remind(daemonOf(ctx), getBot(bot.id) ?? bot, res.text)
  if (res.replaced) return { saved: true, path: res.path, version: res.version }
  throw new ApiError(
    `${res.path} changed since you read it (another chat of yours wrote to it). Nothing was overwritten: your text is kept at ${res.kept}. Read it again with \`memory\`, merge, and save with the new version.`,
    "MEMORY_CHANGED",
    { path: res.path, version: res.version, kept: res.kept },
  )
}

const WHO =
  "Your own memory only: Rove finds the bot from the session this runs in (its chat or one of its groups), never from flags."

export const MEMORY_VERBS: readonly VerbSpec[] = [
  {
    name: "memory",
    group: "read",
    summary: `Read your MEMORY.md, or memory/<topic>.md. ${WHO} Returns { path, text, version }: pass version to \`memory-save --expect\`.`,
    flags: [TOPIC],
    handler: read,
  },
  {
    name: "memory-add",
    brief: "Append a fact to your MEMORY.md or a topic file.",
    group: "edit",
    summary: `Append a fact to your MEMORY.md (or memory/<topic>.md) under a lock shared by your chat and every group you are in. A fact already there is not added again. \`--topic open\` is the list of things left with the owner: Rove dates the line, a line with the same text is replaced, and Rove wakes you to ask when your chat has been still for an hour (or at --at) and the owner is using Rove, or when they come back to it. ${WHO} Returns { added, path, version }.`,
    flags: [
      ...TEXT_FLAGS,
      TOPIC,
      {
        name: "at",
        type: "string",
        placeholder: '"YYYY-MM-DD HH:MM"',
        description: "With --topic open: do not ask the owner about it before this local time.",
      },
      {
        name: "asked",
        type: "bool",
        description:
          "With --topic open: you are asking the owner about this line now. Rove counts it; two is the most.",
      },
    ],
    handler: add,
  },
  {
    name: "memory-save",
    brief: "Replace your MEMORY.md or a topic file, if it is still the version you read.",
    group: "edit",
    summary: `Replace your MEMORY.md (or memory/<topic>.md) with new text, only if it is still the version you read. When it changed meanwhile nothing is overwritten: your text is kept in memory/conflicts/ and MEMORY_CHANGED tells you to read again and merge. ${WHO} Returns { saved, path, version }.`,
    flags: [
      ...TEXT_FLAGS,
      TOPIC,
      {
        name: "expect",
        type: "string",
        required: true,
        placeholder: "VERSION",
        description: "The version `memory` returned.",
      },
    ],
    handler: save,
  },
]
