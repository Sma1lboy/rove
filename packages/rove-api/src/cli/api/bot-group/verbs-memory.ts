import { existsSync } from "node:fs"
import {
  appendMemory,
  createMemory,
  deleteMemory,
  editMemory,
  memoryPath,
  readMemory,
  replaceMemory,
  topicAsSaved,
} from "@sma1lboy/rove-core/bots/bot-files.ts"
import {
  type LineEdit,
  MEMORY_TYPES,
  type MemoryType,
  OPEN_TOPIC,
  editLine,
  indexSize,
} from "@sma1lboy/rove-core/bots/home/memory-lines.ts"
import { linksIn, raise } from "@sma1lboy/rove-core/bots/home/raised.ts"
import { editOpen, noteOpen, parseAt, remind } from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { type BotRecord, getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { ApiError, type FlagSpec, type VerbContext, type VerbSpec } from "../verbs/types.ts"
import { TEXT_FLAGS, ownWrite, selfBot, textOf } from "./group-self.ts"

const TOPIC: FlagSpec = {
  name: "topic",
  type: "string",
  placeholder: "NAME",
  description: "The memory in memory/NAME.md instead of MEMORY.md (letters, digits, - and _; capitals do not matter).",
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

function topicOf(ctx: VerbContext, bot: BotRecord): string | undefined {
  const given = ctx.args.str("topic")
  return given === undefined ? undefined : topicAsSaved(bot.id, given)
}

const withIndex = (bot: BotRecord) => ({ index: indexSize(readMemory(bot.id).text) })

async function reminded(
  ctx: VerbContext,
  bot: BotRecord,
  text: string,
  at?: number,
): Promise<{ reminderError?: string }> {
  try {
    await remind(daemonOf(ctx), getBot(bot.id) ?? bot, text, at)
    return {}
  } catch (err) {
    return { reminderError: errorMessage(err) }
  }
}

async function read(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  return guarded(() => readMemory(bot.id, topicOf(ctx, bot)))
}

async function addOpen(ctx: VerbContext, bot: BotRecord, given: string): Promise<unknown> {
  const asked = ctx.args.bool("asked") === true
  const when = ctx.args.str("at")
  const text = bot.chat ? inConversation(given, bot.taskId) : given
  const at = when === undefined ? undefined : parseAt(when)
  if (at === null) throw new ApiError('--at takes a local time like "2026-12-28 10:00"', "BAD_FLAG")
  const now = Date.now()
  if (asked) {
    const verdict = guarded(() => raise(bot.id, { topic: text, links: linksIn(text) }, now))
    if (!verdict.say) return verdict
  }
  const noted = guarded(() => editMemory(bot.id, OPEN_TOPIC, (old) => noteOpen(old, text, now, { at, asked })))
  const reminder = await reminded(ctx, bot, noted.text, asked ? undefined : (at ?? now + 60 * 60_000))
  return { added: true, path: noted.path, version: noted.version, ...reminder }
}

async function add(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  const text = textOf(ctx)
  const topic = topicOf(ctx, bot)
  const type = ctx.args.str("type") as MemoryType | undefined
  const description = ctx.args.str("description")?.trim()
  const fresh = type !== undefined || description !== undefined
  if (topic === OPEN_TOPIC) {
    if (fresh) throw new ApiError("--type and --description do not go with --topic open", "BAD_FLAG")
    return addOpen(ctx, bot, text)
  }
  if (ctx.args.present("asked") || ctx.args.present("at"))
    throw new ApiError("--at and --asked go with --topic open", "BAD_FLAG")
  if (topic && type && description) {
    const made = await ownWrite(ctx, bot.id, () =>
      guarded(() => createMemory(bot.id, topic, { type, description, text })),
    )
    return { added: true, path: made.path, version: made.version, ...withIndex(bot) }
  }
  if (fresh || !topic || !guarded(() => existsSync(memoryPath(bot.id, topic))))
    throw new ApiError(
      `a new memory needs --topic NAME, --type ${MEMORY_TYPES.join("|")} and --description "one line" with its text; without --type and --description the text goes to a memory that exists`,
      "MISSING_FLAG",
    )
  const res = await ownWrite(ctx, bot.id, () => guarded(() => appendMemory(bot.id, topic, text)))
  return { added: res.added, path: res.path, version: res.version, ...withIndex(bot) }
}

async function bringUp(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  const { args } = ctx
  return guarded(() =>
    raise(bot.id, {
      topic: args.require("topic"),
      links: linksIn(args.str("link") ?? ""),
      worse: args.bool("worse"),
      blocks: args.bool("blocks"),
      answered: args.bool("answered"),
    }),
  )
}

async function edit(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  const topic = topicOf(ctx, bot)
  const open = topic === OPEN_TOPIC
  const old = textOf(ctx, "old")
  const next = ctx.args.raw("new") === "" && !ctx.args.present("new-file") ? "" : textOf(ctx, "new")
  if (!next.trim() && ctx.args.present("new-file"))
    throw new ApiError('--new-file is empty; to remove the line pass --new ""', "BAD_FLAG")
  const done: { edit?: LineEdit } = {}
  const res = await ownWrite(ctx, bot.id, () =>
    guarded(() =>
      editMemory(bot.id, topic, (text) => {
        done.edit = (open ? editOpen : editLine)(text, old, next)
        return done.edit.text
      }),
    ),
  )
  const more = open ? await reminded(ctx, bot, res.text) : withIndex(bot)
  const { was, now } = done.edit ?? {}
  return { was, now, path: res.path, version: res.version, ...more }
}

async function remove(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  const topic = topicAsSaved(bot.id, ctx.args.require("topic"))
  if (topic === OPEN_TOPIC)
    throw new ApiError('memory/open.md is a list: remove a line with `memory-edit --topic open --new ""`', "BAD_MEMORY")
  const gone = await ownWrite(ctx, bot.id, () => guarded(() => deleteMemory(bot.id, topic)))
  return { deleted: true, path: gone.path, was: gone.text, ...withIndex(bot) }
}

async function save(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  const text = textOf(ctx)
  const topic = topicOf(ctx, bot)
  const open = topic === OPEN_TOPIC
  const res = await ownWrite(ctx, bot.id, () =>
    guarded(() => replaceMemory(bot.id, topic, text, ctx.args.require("expect"))),
  )
  if (res.replaced) {
    const more = open ? await reminded(ctx, bot, res.text) : withIndex(bot)
    return { saved: true, path: res.path, version: res.version, ...more }
  }
  throw new ApiError(
    `${res.path} changed since you read it (another chat of yours wrote to it). Nothing was overwritten: your text is kept at ${res.kept}. Read it again with \`memory\`, merge, and save with the new version.`,
    "MEMORY_CHANGED",
    { path: res.path, version: res.version, kept: res.kept },
  )
}

const WHO =
  "Your own memory only: Rove finds the bot from the session this runs in (its chat or one of its groups), never from flags."
const INDEX =
  "`index` is the size of MEMORY.md, with a `notice` near the 200 lines or 25 KB a new conversation loads, or an `error` over it; the write still happens."

export const MEMORY_VERBS: readonly VerbSpec[] = [
  {
    name: "bot-raise",
    brief: "Ask whether you may bring a thing up unasked.",
    group: "edit",
    summary:
      "Before you tell the owner something they did not ask for: name it, and Rove says whether to. It refuses what you or another bot said in the last day, and what was said three times while the owner was around without them taking it up; that rests for seven days. The same --link is the same topic under any name. Rove keeps topic, link and time on this computer, for all bots, for thirty days. Returns { say: true } or { say: false, why }.",
    flags: [
      {
        name: "topic",
        type: "string",
        required: true,
        placeholder: "WORDS",
        description: "The thing in two to five plain words, the same words each time.",
      },
      {
        name: "link",
        type: "string",
        placeholder: "URL",
        description: "Its web page, file or question, when it has one.",
      },
      { name: "worse", type: "bool", description: "It got worse since it was last said. Passes a rest once." },
      {
        name: "blocks",
        type: "bool",
        description: "It now blocks something the owner asked for. Passes a rest once.",
      },
      { name: "answered", type: "bool", description: "The owner took it up since. The count starts again." },
    ],
    handler: bringUp,
  },
  {
    name: "memory",
    group: "read",
    summary: `Read your MEMORY.md (the index of your memories), or one memory, memory/<topic>.md. ${WHO} Returns { path, text, version }: pass version to \`memory-save --expect\`.`,
    flags: [TOPIC],
    handler: read,
  },
  {
    name: "memory-add",
    brief: "Save a new memory with its index line, or add text to one.",
    group: "edit",
    summary: `Save a memory. With --type and --description it writes memory/<topic>.md and its line in MEMORY.md together, and refuses a topic that exists. Without them it appends the text to an existing memory, unless it is already there. Your chat and every group you are in share one lock, and Rove keeps the \`modified\` time. \`--topic open\` is the list of things left with the owner: Rove dates the line, a line with the same text is replaced, and Rove wakes you to ask when your chat has been still for an hour (or at --at) and the owner is using Rove, or when they come back to it. ${WHO} ${INDEX} Returns { added, path, version, index }; \`reminderError\` means the open line is saved and Rove sets its reminder at the next start.`,
    flags: [
      ...TEXT_FLAGS,
      TOPIC,
      {
        name: "type",
        type: "enum",
        values: MEMORY_TYPES,
        description:
          "What a new memory is about: the owner, how they want you to work, ongoing work and decisions, or where to find something.",
      },
      {
        name: "description",
        type: "string",
        placeholder: "TEXT",
        description: "A new memory in one line, which is also its hint in MEMORY.md.",
      },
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
          "With --topic open: you are asking the owner about this line now. Rove counts it; two is the most. `say: false` means it was said too often or too lately: leave it out.",
      },
    ],
    handler: add,
  },
  {
    name: "memory-edit",
    brief: "Change or remove one line of a memory or of MEMORY.md.",
    group: "edit",
    summary: `Change or remove one line of your MEMORY.md (or memory/<topic>.md) under the same lock as \`memory-add\`, so lines other chats write meanwhile stay. --old is any part of the line that no other line has; the whole line becomes --new, and \`--new ""\` removes it. When no line or several lines match, nothing changes and the error says which. Rove keeps the list marker, and a changed \`description\` reaches the index line too; a line in \`--topic open\` keeps its dates and its reminder. ${WHO} ${INDEX} Returns { was, now, path, version, index }.`,
    flags: [
      { name: "old", type: "string", placeholder: "TEXT", description: "Part of the line to change, or all of it." },
      {
        name: "old-file",
        type: "string",
        file: "sent",
        placeholder: "PATH",
        description: "Read --old from this file (`-` = stdin).",
      },
      {
        name: "new",
        type: "string",
        emptyOk: true,
        placeholder: "TEXT",
        description: 'The whole new line; "" removes the line.',
      },
      {
        name: "new-file",
        type: "string",
        file: "sent",
        placeholder: "PATH",
        description: "Read --new from this file (`-` = stdin).",
      },
      TOPIC,
    ],
    handler: edit,
  },
  {
    name: "memory-delete",
    brief: "Delete one memory and its index line.",
    group: "edit",
    summary: `Delete memory/<topic>.md and its line in MEMORY.md together. A line that only mentions it among other things stays. ${WHO} ${INDEX} Returns { deleted, path, was, index }; \`was\` is the deleted text.`,
    flags: [{ ...TOPIC, required: true, description: "The memory to delete, memory/NAME.md." }],
    handler: remove,
  },
  {
    name: "memory-save",
    brief: "Replace your MEMORY.md or a topic file, if it is still the version you read.",
    group: "edit",
    summary: `Replace your MEMORY.md (or memory/<topic>.md) with new text, only if it is still the version you read. When it changed meanwhile nothing is overwritten: your text is kept in memory/conflicts/ and MEMORY_CHANGED tells you to read again and merge. It makes no new memory: that is \`memory-add\`. ${WHO} ${INDEX} Returns { saved, path, version, index }.`,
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
