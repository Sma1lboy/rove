import { appendMemory, readMemory, replaceMemory } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { ApiError, type FlagSpec, type VerbContext, type VerbSpec } from "../verbs/types.ts"
import { TEXT_FLAGS, selfBot, textOf } from "./group-self.ts"

const TOPIC: FlagSpec = {
  name: "topic",
  type: "string",
  placeholder: "NAME",
  description: "Use memory/NAME.md instead of MEMORY.md (letters, digits, - and _).",
}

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
  const text = textOf(ctx)
  const res = guarded(() => appendMemory(bot.id, ctx.args.str("topic"), text))
  return { added: res.added, path: res.path, version: res.version }
}

async function save(ctx: VerbContext): Promise<unknown> {
  const bot = await selfBot(ctx)
  const text = textOf(ctx)
  const res = guarded(() => replaceMemory(bot.id, ctx.args.str("topic"), text, ctx.args.require("expect")))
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
    summary: `Append a fact to your MEMORY.md (or memory/<topic>.md) under a lock shared by your chat and every group you are in. A fact already there is not added again. ${WHO} Returns { added, path, version }.`,
    flags: [...TEXT_FLAGS, TOPIC],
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
