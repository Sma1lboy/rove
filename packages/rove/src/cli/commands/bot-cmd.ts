import { parseArgs } from "node:util"
import { defaultApiRuntime, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { botListRows } from "@sma1lboy/rove-api/cli/api/runtime/bot-rows.ts"
import { wakeExitedBot } from "@sma1lboy/rove-api/cli/api/runtime/bot-wake.ts"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { readMemory } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { describeBot } from "@sma1lboy/rove-core/bots/home/describe.ts"
import { OPEN_TOPIC } from "@sma1lboy/rove-core/bots/home/memory-lines.ts"
import { lookStands, readLook } from "@sma1lboy/rove-core/bots/home/open-look.ts"
import {
  PRESENT_MS,
  QUIET_MS,
  botTab,
  dueByDate,
  dueNow,
  moveReminder,
} from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import {
  botCheckins,
  botEffortLevels,
  botEngine,
  ensureBotSession,
  setBotEffort,
  setBotModel,
} from "@sma1lboy/rove-core/bots/session.ts"
import { type BotRecord, botHome, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { hasHelpFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { chatMovedAt } from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"

import { botTable } from "./bot-table.ts"

const CLI = `${ROVE_PRODUCT_NAME} bot`

export const USAGE = `Usage:
  ${CLI} create NAME [--prompt TEXT | --soul-file PATH] [--hello TEXT] [--id ID] [--engine ENGINE]
                    [--model MODEL] [--effort LEVEL] [--look JSON] [--no-hello] [--json]
                                      make the bot, open its session and have it greet you.
                                      --prompt: what it is for (goes into its SOUL.md);
                                      --soul-file: its whole SOUL.md; --hello: the first thing it does
  ${CLI} install URL|PATH [--id ID] [--engine ENGINE] [--no-hello] [--json]
                                      the same, from a bot package: JSON { name, id?, prompt?, soul?,
                                      look?, routines?, requires? }
  ${CLI} list [--json]
  ${CLI} show ID [--json]
  ${CLI} open ID [--json]             make sure the bot has its pinned session; prints the task id
  ${CLI} set ID --description TEXT [--json]
                                      say in one line what the bot does (at most 60 characters).
                                      Your line stays until you change it; an empty TEXT lets the
                                      bot write its own again
  ${CLI} set ID [--model MODEL] [--effort LEVEL] [--json]
                                      run the bot on another model or effort from now on. A
                                      running conversation switches model at once; a Codex bot
                                      also switches effort at once, others at their next start
  ${CLI} pause ID | resume ID
  ${CLI} due ID [--json]              say whether to bring up unfinished things now; exits 3
                                      when not. Rove runs this before it wakes the bot

A bot is a standing personal agent: a home directory under ~/.rove/bots/<id>/ with SOUL.md (who it
is), MEMORY.md (what it has learned) and AGENTS.md (how it works), plus one pinned session there.
A new bot is sent its first message at once; --no-hello leaves it waiting for yours. Talk to it with \`${ROVE_PRODUCT_NAME} api send --task-id <its task id>\`. NAME is what you read (any
language); ID is lowercase ASCII, made from NAME when not given.`

class UsageError extends Error {}

function need(id: string | undefined): BotRecord {
  if (!id) throw new UsageError("which bot? give its ID")
  const bot = getBot(id)
  if (!bot) throw new Error(`no bot "${id}" (see \`${CLI} list\`)`)
  return bot
}

function line(bot: BotRecord): string {
  return [bot.id, bot.name, bot.paused ? "paused" : "active", bot.taskId ?? "no session"].join("  ")
}

function print(json: boolean | undefined, value: unknown, text: string): void {
  console.log(json ? JSON.stringify(value) : text)
}

interface BotParsedValues {
  id?: string
  engine?: string
  prompt?: string
  "soul-file"?: string
  hello?: string
  model?: string
  effort?: string
  look?: string
  description?: string
  "no-hello"?: boolean
  json?: boolean
}

async function runBotCreate(
  verb: "create" | "install",
  arg: string | undefined,
  values: BotParsedValues,
): Promise<void> {
  if (!arg) throw new UsageError(verb === "create" ? "create needs a NAME" : "install needs a URL or a path")
  const session = await openDaemonSession()
  try {
    const made = (await invokeVerb(
      "bot-create",
      [
        verb === "create" ? "--name" : "--from",
        arg,
        ...(["id", "engine", "prompt", "soul-file", "hello", "model", "effort", "look"] as const).flatMap((flag) =>
          values[flag] ? [`--${flag}`, values[flag]] : [],
        ),
        ...(values["no-hello"] ? ["--no-hello"] : []),
      ],
      { client: session.client },
    )) as {
      bot: BotRecord
      home: string
      taskId: string
      greetError?: string
      routines?: { name: string; schedule?: string; events?: string[] }[]
      routineError?: string
    }
    const jobs = (made.routines ?? [])
      .map((r) => `\nRoutine: ${r.name} (${[r.schedule, ...(r.events ?? [])].filter(Boolean).join(", ")})`)
      .join("")
    print(values.json, made, `Created ${made.bot.id} in ${made.home}\n${made.taskId}${jobs}`)
    if (made.routineError) process.stderr.write(`${CLI}: a routine was not created: ${made.routineError}\n`)
    if (made.greetError) process.stderr.write(`${CLI}: the first message did not go out: ${made.greetError}\n`)
  } finally {
    session.close()
  }
}

async function runBotSet(bot: BotRecord, values: BotParsedValues): Promise<void> {
  const model = values.model?.trim()
  const effort = values.effort?.trim()
  if (!model && !effort) throw new UsageError("set needs --model MODEL or --effort LEVEL")
  const levels = botEffortLevels(botEngine(bot))
  if (effort && !levels.includes(effort))
    throw new UsageError(`${botEngine(bot)} takes ${levels.join(", ") || "no effort setting"}, not ${effort}`)
  const session = await openDaemonSession()
  try {
    const tab = bot.taskId ? canonicalEngineTab(readTabsSnapshot(bot.taskId)?.tabs ?? [])?.id : undefined
    const set = [
      ...(model ? [{ name: model, ...(await setBotModel(session.client, bot, model, tab)) }] : []),
      ...(effort ? [{ name: effort, ...(await setBotEffort(session.client, bot, effort, tab)) }] : []),
    ]
    const next = getBot(bot.id) ?? bot
    const live = set.every((one) => one.live)
    const said = set.map((one) => `${one.name}${one.live ? "  (switched now)" : ""}`).join("  ")
    print(values.json, { bot: next, taskId: set[0]?.taskId, live }, `${line(next)}  ${said}`)
  } finally {
    session.close()
  }
}

async function notDue(bot: BotRecord): Promise<string | null> {
  const now = Date.now()
  if (!bot.taskId || bot.paused) return "the bot is paused or has no session"
  const { text } = readMemory(bot.id, OPEN_TOPIC)
  if (!dueNow(text, now)) return "nothing is due"
  const session = await openDaemonSession()
  try {
    const { client } = session
    if ((await botCheckins(client, bot.id)) === false) return "its check-ins are off"
    const { ownerActiveAt, ownerBackAt } = await client.request<{ ownerActiveAt?: string; ownerBackAt?: string }>(
      "ui.viewers",
      {},
    )
    if (!ownerActiveAt || now - Date.parse(ownerActiveAt) > PRESENT_MS) return "the owner is not using Rove"
    if (lookStands(text, readLook(bot.id), now, ownerBackAt ? Date.parse(ownerBackAt) : undefined))
      return "the bot looked at this list already and nothing changed"
    const still = now - (chatMovedAt(bot.taskId, botTab(bot.taskId)) ?? 0)
    if (still < QUIET_MS && !dueByDate(text, now)) {
      await moveReminder(client, bot, now - still + QUIET_MS)
      return "its chat was active within the hour"
    }
    const { tasks } = await client.request<{ tasks: SerializedTask[] }>("task.list", {})
    const task = tasks.find((row) => row.id === bot.taskId)
    if (task) await wakeExitedBot(client, defaultApiRuntime, task)
    return null
  } finally {
    session.close()
  }
}

export async function runBotSubcommand(argv: readonly string[]): Promise<void> {
  const [verb, ...rest] = argv
  try {
    if (!verb || verb === "--help" || verb === "-h" || verb === "help" || hasHelpFlag(rest)) {
      console.log(USAGE)
      return
    }
    if (!SUBCOMMAND_VERBS.bot.includes(verb)) throw new UsageError(`unknown verb: ${verb}`)
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        id: { type: "string" },
        engine: { type: "string" },
        prompt: { type: "string" },
        "soul-file": { type: "string" },
        hello: { type: "string" },
        model: { type: "string" },
        effort: { type: "string" },
        look: { type: "string" },
        description: { type: "string" },
        "no-hello": { type: "boolean" },
        json: { type: "boolean" },
      },
    })
    const [arg] = positionals
    if (verb === "create" || verb === "install") return await runBotCreate(verb, arg, values)
    if (verb === "list") {
      const bots = await botListRows()
      const text = botTable(bots, process.stdout.columns)
      print(values.json, { bots }, text || `No bots. Make one: ${CLI} create NAME`)
      return
    }
    const bot = need(arg)
    if (verb === "show") {
      const about = describeBot(bot)
      const text = [line(bot), about.description, botHome(bot.id)].filter(Boolean).join("\n")
      print(values.json, { bot: { ...bot, ...about }, home: botHome(bot.id) }, text)
      return
    }
    if (verb === "open") {
      const session = await openDaemonSession()
      try {
        const taskId = await ensureBotSession(session.client, bot)
        print(values.json, { taskId }, taskId)
      } finally {
        session.close()
      }
      return
    }
    if (verb === "set" && values.description !== undefined) {
      const text = values.description.trim()
      const args = ["--id", bot.id, ...(text ? ["--text", text] : ["--clear"]), "--owner"]
      const session = await openDaemonSession()
      try {
        const done = (await invokeVerb("bot-describe", args, { client: session.client })) as { bot: BotRecord }
        print(values.json, done, `${line(done.bot)}  ${done.bot.description ?? ""}`)
      } finally {
        session.close()
      }
      return
    }
    if (verb === "set") return await runBotSet(bot, values)
    if (verb === "due") {
      const why = await notDue(bot)
      print(values.json, { due: why === null, ...(why ? { why } : {}) }, why ?? "due")
      if (why) process.exit(3)
      return
    }
    const next = updateBot(bot.id, { paused: verb === "pause" })
    print(values.json, { bot: next }, line(next))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const code = (err as { code?: string }).code
    process.stderr.write(`${CLI}: ${message}\n`)
    if (err instanceof UsageError || code?.startsWith("ERR_PARSE_ARGS")) {
      process.stderr.write(`\n${USAGE}\n`)
      process.exit(2)
    }
    process.exit(1)
  }
}
