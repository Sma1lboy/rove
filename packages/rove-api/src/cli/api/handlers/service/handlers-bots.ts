import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { type BotLook, LOOK_EXAMPLE, LOOK_GUIDE, LOOK_PARTS, botLook, newLook } from "@sma1lboy/rove-core/bots/look.ts"
import { MAKE_BOT_OK, MAKE_BOT_SKILL } from "@sma1lboy/rove-core/bots/make-bot-skill.ts"
import {
  DEFAULT_BOT_ENGINE,
  botEffortLevels,
  botSessionRenamed,
  ensureBotSession,
} from "@sma1lboy/rove-core/bots/session.ts"
import {
  BOT_WAKE,
  type BotMaker,
  ROVE_BOT,
  botHome,
  createBot,
  getBot,
  listBots,
  roveBotPrompt,
  updateBot,
} from "@sma1lboy/rove-core/bots/store.ts"
import { findClaudeBinary } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/binary.ts"
import { engineEntry, headlessEngineIds } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import type { Gate } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { ownRename } from "../../bot-group/group-self.ts"
import {
  type PackageRequires,
  type PackageRoutine,
  missingRequirements,
  packageRequires,
  packageRoutines,
  requirementChecks,
} from "../../runtime/bot-package.ts"
import { botListRows } from "../../runtime/bot-rows.ts"
import { ownSession } from "../../runtime/dispatcher.ts"
import { WEB_URL } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "../../verbs/types.ts"
import { daemonOf, lookFlag } from "../handler-helpers.ts"
import { assertDefaultEngineRunsModel } from "../session/handlers-engines.ts"

export { BOT_WAKE }
const WAKE =
  "You were just created. Greet me in one short sentence, then set yourself up with me as “Setting yourself up” in AGENTS.md says."
const WAKE_BRIEFED =
  "You were just created, and SOUL.md already says what you are for. Read it. Greet me in one short sentence, say in one or two lines what you will do for me, and ask me only for what you still need before you can start."
const WAKE_ROVE =
  "You were just created. Greet me in one short sentence, then give me three examples of what I can ask you right now, in the words of somebody who never opens a terminal, like “Make me a small web page”, “How far are my sessions?”, “Send me a summary every morning”. No paths, no commands, no “worker” or “repository”."

const PACKAGE_MAX = 64_000
const PROMPT_MAX = 8000

export const botDeps = {
  async read(src: string): Promise<string> {
    if (!WEB_URL.test(src)) return readFileSync(resolve(expandTilde(src)), "utf8")
    if (!/^https:\/\//i.test(src)) throw new Error("a bot package is fetched over https only")
    const res = await fetch(src, { signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`${src} answered ${res.status}`)
    return res.text()
  },
  claude: (): Promise<string> => findClaudeBinary(),
  has: requirementChecks,
  self: (ctx: VerbContext): Promise<{ taskId: string } | null> =>
    ctx.caller.cli ? ownSession(daemonOf(ctx)).catch(() => null) : Promise.resolve(null),
  async send(ctx: VerbContext, taskId: string, prompt: string, signed = false): Promise<void> {
    const { runVerb } = await import("../../runtime/invoke.ts")
    await runVerb(
      "send",
      { argv: ["--task-id", taskId, ...(signed ? [] : ["--plain"]), "--prompt", prompt] },
      { client: ctx.client, runtime: ctx.runtime, caller: ctx.caller },
    )
  },
}

interface BotPackage {
  readonly name: string
  readonly id?: string
  readonly prompt?: string
  readonly soul?: string
  readonly look?: BotLook
  readonly routines: readonly PackageRoutine[]
  readonly requires: PackageRequires
}

async function botPackage(ctx: VerbContext, src: string): Promise<BotPackage> {
  const bad = (why: string) => new ApiError(`bot package ${src}: ${why}`, "BAD_BOT_PACKAGE")
  const sent = ctx.caller.insideWorktree !== undefined && !WEB_URL.test(src)
  const text = sent ? Promise.resolve(ctx.args.readSent(resolve(expandTilde(src)))) : botDeps.read(src)
  const raw = await text.catch((err) => {
    throw bad(err instanceof Error ? err.message : String(err))
  })
  if (raw.length > PACKAGE_MAX) throw bad(`larger than ${PACKAGE_MAX} characters`)
  let data: Record<string, unknown>
  try {
    data = JSON.parse(raw)
  } catch {
    throw bad("not JSON")
  }
  const { name, id, prompt, soul, look, routines, requires } = data ?? {}
  if (typeof name !== "string" || !name.trim() || name.length > 80) throw bad("needs a `name` of at most 80 characters")
  if (id !== undefined && typeof id !== "string") throw bad("`id` must be text")
  if (prompt !== undefined && (typeof prompt !== "string" || prompt.length > PROMPT_MAX))
    throw bad(`\`prompt\` must be text of at most ${PROMPT_MAX} characters`)
  if (soul !== undefined && (typeof soul !== "string" || soul.length > PROMPT_MAX))
    throw bad(`\`soul\` must be text of at most ${PROMPT_MAX} characters`)
  const jobs = packageRoutines(routines)
  if (typeof jobs === "string") throw bad(jobs)
  const needs = packageRequires(requires)
  if (typeof needs === "string") throw bad(needs)
  const face = packageLook(look)
  return {
    name,
    ...(id ? { id } : {}),
    ...(prompt ? { prompt } : {}),
    ...(soul?.trim() ? { soul } : {}),
    ...(face ? { look: face } : {}),
    routines: jobs,
    requires: needs,
  }
}

async function ownerOk(ctx: VerbContext): Promise<{ madeBy?: BotMaker; look?: BotLook }> {
  const self = await botDeps.self(ctx)
  const maker = botOfTask(self?.taskId)
  const id = ctx.args.str("gate")
  const { gates } = id
    ? await daemonOf(ctx).request<{ gates: Gate[] }>("gate.list", { status: "answered" })
    : { gates: [] }
  const gate = gates.find((g) => g.id === id)
  const shown = gate?.answer?.look ?? gate?.look
  const look = shown ? { look: botLook(shown) } : {}
  if (!self || !maker) return look
  const refuse = (why: string) =>
    new ApiError(`a bot makes another bot only after the owner approved it: ${why}`, "BOT_NEEDS_OWNER_OK", {
      hint: `follow the ${MAKE_BOT_SKILL} skill in your home: show the owner the draft, raise a gate with the option \`${MAKE_BOT_OK}\`, wait for their answer, then pass --gate g-N`,
    })
  if (!id) throw refuse("pass --gate g-N")
  if (gate?.taskId !== self.taskId) throw refuse(`${id} is not an answered gate of yours`)
  if (gate.answer?.option !== MAKE_BOT_OK) throw refuse(`the owner did not answer ${id} with \`${MAKE_BOT_OK}\``)
  if (gate.answer.by === "cli") throw refuse(`${id} was answered from a shell, not by the owner in Rove`)
  if (listBots().some((bot) => bot.madeBy?.gate === id && bot.madeBy.bot === maker.id))
    throw refuse(`${id} already made a bot; ask again for another`)
  return { madeBy: { bot: maker.id, gate: id }, ...look }
}

function soulFile(ctx: VerbContext): string | undefined {
  const path = ctx.args.path("soul-file")
  if (path === undefined) return undefined
  if (ctx.args.str("prompt") !== undefined)
    throw new ApiError("pass --prompt or --soul-file, not both", "CONFLICTING_FLAGS", helpStep("bot-create"))
  let text: string
  try {
    text = ctx.args.readSent(path)
  } catch (err) {
    throw new ApiError(`cannot read --soul-file ${path}: ${err instanceof Error ? err.message : err}`, "BAD_BOT")
  }
  if (!text.trim() || text.length > PROMPT_MAX)
    throw new ApiError(`--soul-file must hold 1 to ${PROMPT_MAX} characters`, "BAD_BOT")
  return text
}

function packageLook(value: unknown): BotLook | undefined {
  try {
    return value === undefined ? undefined : newLook(value)
  } catch {
    return undefined
  }
}

export async function validateBotEngine(engine: string): Promise<void> {
  if (!engineEntry(engine).headless)
    throw new ApiError(`${engine} cannot run a bot: it has no headless mode`, "BAD_BOT")
  if (engine === "claude")
    await botDeps.claude().catch(() => {
      throw new ApiError(
        "Claude Code is not installed on this machine. Install it, or pass --engine.",
        "ENGINE_NOT_INSTALLED",
      )
    })
}

export function assertBotEffort(engine: string, effort: string): void {
  const levels = botEffortLevels(engine)
  if (levels.includes(effort)) return
  throw new ApiError(
    levels.length > 0
      ? `a ${engine} bot takes ${levels.join(", ")}, not ${JSON.stringify(effort)}`
      : `a ${engine} bot has no effort setting`,
    "BAD_EFFORT",
    { engine, levels },
  )
}

async function createBotRoutines(
  ctx: VerbContext,
  bot: { readonly id: string; readonly name: string },
  taskId: string,
  jobs: readonly PackageRoutine[],
): Promise<{
  routines: { id: string; name: string; schedule?: string; events?: string[] }[]
  routineError?: string
}> {
  const routines: { id: string; name: string; schedule?: string; events?: string[] }[] = []
  let routineError: string | undefined
  for (const job of jobs) {
    const name = `${bot.name}: ${job.name}`
    try {
      const made = await daemonOf(ctx).request<{ automation: { id: string } }>("automation.create", {
        name,
        prompt: job.prompt,
        workDir: botHome(bot.id),
        ...(job.schedule ? { schedule: job.schedule } : {}),
        ...(job.events ? { eventTriggers: job.events } : {}),
        ...(job.precheck
          ? {
              precheck: { command: job.precheck, timeoutSeconds: 120, ...(job.fireOn ? { fireOn: job.fireOn } : {}) },
            }
          : {}),
        target: { kind: "existing-tab", taskId, tabId: "tab-1" },
      })
      routines.push({
        id: made.automation.id,
        name,
        ...(job.schedule ? { schedule: job.schedule } : {}),
        ...(job.events ? { events: job.events.map((e) => e.kind) } : {}),
      })
    } catch (err) {
      routineError = `${name}: ${err instanceof Error ? err.message : String(err)}`
      break
    }
  }
  return { routines, routineError }
}

async function greetNewBot(
  ctx: VerbContext,
  taskId: string,
  hello: string | undefined,
): Promise<{ greeted: boolean; greetError?: string }> {
  if (!hello) return { greeted: false }
  try {
    await botDeps.send(ctx, taskId, hello)
    return { greeted: true }
  } catch (err) {
    return { greeted: false, greetError: err instanceof Error ? err.message : String(err) }
  }
}

async function botCreate(ctx: VerbContext): Promise<unknown> {
  const { args } = ctx
  const rove = args.str("template") === ROVE_BOT
  const from = args.str("from")
  if (rove && from)
    throw new ApiError("pass --template or --from, not both", "CONFLICTING_FLAGS", helpStep("bot-create"))
  const pkg = from ? await botPackage(ctx, from) : null
  const missing = pkg ? missingRequirements(pkg.requires, botDeps.has) : []
  if (missing.length > 0)
    throw new ApiError(`this bot needs what is not set up here: ${missing.join("; ")}`, "BOT_REQUIREMENTS_MISSING", {
      hint: "set those up, then install it again; nothing was created",
    })
  const name = args.str("name") ?? pkg?.name
  if (!rove && !name)
    throw new ApiError("pass --name NAME, --from SRC or --template rove", "MISSING_FLAG", helpStep("bot-create"))
  const engine = args.str("engine") ?? DEFAULT_BOT_ENGINE
  if (!args.str("engine")) assertDefaultEngineRunsModel(args, engine, "engine")
  await validateBotEngine(engine)
  const effort = args.str("effort")?.trim() || undefined
  if (effort) assertBotEffort(engine, effort)
  const soul = soulFile(ctx) ?? (args.str("prompt") === undefined ? pkg?.soul : undefined)
  const asked = lookFlag(ctx, "bot-create")
  const model = args.str("model")?.trim()
  const ok = await ownerOk(ctx)
  const look = ok.look ?? asked ?? pkg?.look
  const base = { engine, cli: ROVE_PRODUCT_NAME, ...(ok.madeBy ? { madeBy: ok.madeBy } : {}) }
  const old = rove ? getBot(ROVE_BOT) : null
  let bot = old
  try {
    bot ??= rove
      ? createBot({ ...base, name: "Rove", id: ROVE_BOT, prompt: roveBotPrompt(ROVE_PRODUCT_NAME) })
      : createBot({
          ...base,
          name: name as string,
          id: args.str("id") ?? pkg?.id,
          ...(soul ? { soul } : { prompt: args.str("prompt") ?? pkg?.prompt }),
          ...(look ? { look } : {}),
        })
  } catch (err) {
    throw new ApiError(err instanceof Error ? err.message : String(err), "BAD_BOT")
  }
  if (bot && !old && (model || effort)) bot = updateBot(bot.id, { model, effort })
  const taskId = await ensureBotSession(daemonOf(ctx), bot)
  const { routines, routineError } = !old
    ? await createBotRoutines(ctx, bot, taskId, pkg?.routines ?? [])
    : { routines: [], routineError: undefined }
  const hello =
    args.bool("no-hello") || old
      ? undefined
      : `${BOT_WAKE}${args.str("hello") ?? (rove ? WAKE_ROVE : soul ? WAKE_BRIEFED : WAKE)}`
  const { greeted, greetError } = await greetNewBot(ctx, taskId, hello)
  return {
    ok: true,
    bot,
    home: botHome(bot.id),
    taskId,
    created: !old,
    greeted,
    ...(greetError ? { greetError } : {}),
    ...(routines.length ? { routines } : {}),
    ...(routineError ? { routineError } : {}),
  }
}

async function botRename(ctx: VerbContext): Promise<unknown> {
  const name = ctx.args.str("name")?.trim()
  if (!name || name.length > 80)
    throw new ApiError("pass --name NAME, at most 80 characters", "BAD_BOT", helpStep("bot-rename"))
  const self = await botDeps.self(ctx)
  const mine = botOfTask(self?.taskId)
  const id = ctx.args.str("id") ?? mine?.id
  if (!id) throw new ApiError("pass --id BOT (`bots` lists them)", "MISSING_FLAG", helpStep("bot-rename"))
  if (mine && mine.id !== id)
    throw new ApiError(`a bot renames only itself; "${id}" is not you`, "BOT_RENAME_REFUSED", {
      hint: "drop --id to rename yourself; another bot's name is the owner's to change",
    })
  const bot = getBot(id)
  if (!bot) throw new ApiError(`no bot "${id}"`, "BAD_BOT", { nextCommandArgs: ["api", "bots"] })
  if (!bot.taskId)
    throw new ApiError(`bot "${id}" has no session yet`, "BAD_BOT", { hint: `run \`rove bot open ${id}\` first` })
  const daemon = daemonOf(ctx)
  const { taskId } = bot
  await ownRename(ctx, id, async () => {
    await daemon.request("task.rename", { taskId, title: name })
    await botSessionRenamed(daemon, taskId, name)
  })
  return { ok: true, bot: getBot(id), taskId: bot.taskId }
}

async function botSetLook(ctx: VerbContext): Promise<unknown> {
  const look = lookFlag(ctx, "bot-look")
  const id = ctx.args.str("id")
  if (!look && !id)
    return {
      parts: LOOK_PARTS,
      bots: listBots().map((bot) => ({ id: bot.id, name: bot.name, look: bot.look ?? null })),
    }
  if (!look || !id)
    throw new ApiError(
      "pass --id BOT and --look JSON to change a face, or neither to list the parts",
      "MISSING_FLAG",
      helpStep("bot-look"),
    )
  if (id === ROVE_BOT) throw new ApiError("the Rove bot's face does not change", "BAD_BOT")
  if (!getBot(id)) throw new ApiError(`no bot "${id}"`, "BAD_BOT", { nextCommandArgs: ["api", "bots"] })
  return { ok: true, bot: updateBot(id, { look }) }
}

export const BOT_VERBS: readonly VerbSpec[] = [
  {
    name: "bot-create",
    brief: "Make a bot, open its pinned session and send its first message.",
    group: "create",
    summary:
      "Make a bot (a standing personal agent with a home under ~/.rove/bots/<id>/), open its pinned session and send it its first message, so it greets the owner without a separate `send`: one call, and it is in the sidebar and working. `bot-create --name Scout --prompt \"Each morning, tell me which of my pull requests need me.\"` is the whole thing; --hello gives it a first thing to do, --engine/--model/--look the rest. Returns { bot, home, taskId, created, greeted }; talk to it afterwards with `send --task-id <taskId>`. `--from` installs a bot package: a JSON file `{ name, id?, prompt?, soul?, look?, routines?, requires? }` at an https address or a local path; `soul` is written as the whole SOUL.md, otherwise `prompt` goes under “What I am for”; `look` is its face, and one with parts this Rove does not have is replaced by an automatic one; each of `routines` (`{ name, schedule?, events?, eventFilter?, prompt, precheck?, fireOn? }`, a schedule or events or both) becomes a routine delivering into the bot's chat, its precheck running in the bot's home (also $ROVE_ROUTINE_DIR) (returned as `routines`, a failure as `routineError`); `requires` (`{ connectors?, mods?, cli? }`) is checked first and BOT_REQUIREMENTS_MISSING lists what is missing. Read what a package says before installing one you did not write. `greeted: false` with `greetError` means the bot and its session exist but the first message did not go out. A bot calling this from its own session needs the owner's approval first: `--gate g-N` names a gate it raised that the owner answered `create` in the app, and each gate makes one bot (BOT_NEEDS_OWNER_OK otherwise; the make-bot skill in a bot's home is the whole flow). BAD_BOT: empty name, bad id, an id that is taken, a --soul-file that cannot be read, or a --look with a part that does not exist (the message lists the ones that do). BAD_BOT_PACKAGE: the package could not be read or is not the shape above. ENGINE_NOT_INSTALLED: the default headless engine needs Claude Code.",
    flags: [
      {
        name: "name",
        type: "string",
        placeholder: "NAME",
        description: "What the owner reads, any language. Required unless --template.",
      },
      {
        name: "id",
        type: "string",
        placeholder: "ID",
        description: "Lowercase letters, digits, - and _, at most 32. Default: made from NAME.",
      },
      {
        name: "engine",
        type: "string",
        placeholder: "ENGINE",
        description: `Engine id from \`engine-list\` that can run headless (${headlessEngineIds().join(", ")}). Default: ${DEFAULT_BOT_ENGINE}.`,
      },
      {
        name: "model",
        type: "string",
        placeholder: "MODEL",
        description: "The model the bot runs on, as the engine names it. Default: the engine's own default.",
      },
      {
        name: "effort",
        type: "string",
        placeholder: "LEVEL",
        description:
          "The bot's reasoning effort, one of its engine's levels. BAD_EFFORT names them, or says the engine's bots have none. Default: the engine's own default.",
      },
      {
        name: "look",
        type: "string",
        placeholder: "JSON",
        description: `Its face in the sidebar, picked to fit its name and job: \`${LOOK_EXAMPLE}\`, every key optional. ${LOOK_GUIDE}. Default: one the other bots do not wear. With --gate, the look on the card the owner approved wins.`,
      },
      {
        name: "prompt",
        type: "string",
        placeholder: "TEXT",
        description: "What the bot is for; written into its SOUL.md under “What I am for”.",
      },
      {
        name: "soul-file",
        type: "string",
        file: "sent",
        placeholder: "PATH",
        description:
          "The bot's whole SOUL.md, from a file you wrote (who it is, what it is for, how it talks, what it never does), in place of --prompt. The first message then has the bot read it and say what it will do, instead of asking what it is for.",
      },
      {
        name: "gate",
        type: "string",
        placeholder: "g-N",
        description:
          "From a bot's own session only: the gate the owner answered `create`. Not needed from a shell or a non-bot session.",
      },
      {
        name: "from",
        type: "string",
        file: "sent-or-url",
        placeholder: "URL|PATH",
        description:
          "A bot package to install: JSON `{ name, id?, prompt?, soul?, look?, routines?, requires? }` (other keys are ignored) over https or from a file. `soul` is the whole SOUL.md and wins over `prompt`. --name, --id, --prompt, --soul-file and --look override what it says.",
      },
      {
        name: "template",
        type: "enum",
        values: [ROVE_BOT],
        placeholder: ROVE_BOT,
        description:
          "`rove`: the ready-made bot for Rove itself. If it already exists, returns its session and sends nothing (`created: false`).",
      },
      {
        name: "hello",
        type: "string",
        placeholder: "TEXT",
        description:
          "The first message, in place of the default one that has the bot greet the owner and ask what it is for.",
      },
      { name: "no-hello", type: "bool", description: "Send no first message: the bot waits for your `send`." },
    ],
    handler: botCreate,
  },
  {
    name: "bots",
    group: "read",
    offline: true,
    summary:
      "List the bots on this machine. Returns { bots: [{ id, name, description?, descriptionSource?, state?, lastActiveAt?, taskId?, engine?, look?, paused?, home }] }. `description` is one line on what the bot does or is busy with, `descriptionSource` says who wrote it (`auto` or `manual`; `bot-describe` changes it). `state` is idle, working, waiting (it or a session it started needs the owner), paused or error, left out when the daemon is not running. `lastActiveAt` is when its chat last moved, check-ins included.",
    flags: [],
    handler: async () => ({ bots: await botListRows() }),
  },
  {
    name: "bot-rename",
    brief: "Rename a bot.",
    group: "edit",
    summary:
      "Rename a bot: its record, its pinned session's title, the name its AGENTS.md gives it, the first line of SOUL.md when Rove wrote it, and its check-in routine, so the bots list and the sidebar show the new name. Its id and home folder keep the name it was created with. From a bot's own session, --id defaults to that bot and may name no other (BOT_RENAME_REFUSED): a bot runs this when the owner asked it to pick or change its name. Returns { bot, taskId }. BAD_BOT: empty or over-long name, unknown id, or a bot with no session yet.",
    flags: [
      { name: "name", type: "string", placeholder: "NAME", description: "The new name, any language, at most 80." },
      {
        name: "id",
        type: "string",
        placeholder: "BOT",
        description: "The bot's id from `bots`. Default inside a bot's own session: that bot.",
      },
    ],
    handler: botRename,
  },
  {
    name: "bot-look",
    brief: "List the parts a bot's face is made of, or change a bot's face.",
    group: "edit",
    offline: true,
    summary:
      "With no flags, list what a bot's face can be made of and what each bot wears now: { parts, bots: [{ id, name, look }] }. With --id and --look, give that bot a new face, whole: a part you leave out is taken off. Returns { bot }. An open Rove page shows the new face after a reload. Change a bot's face only when the owner asked. BAD_BOT: unknown id, the Rove bot (its face is fixed), or a part that does not exist (the message lists the ones that do).",
    flags: [
      { name: "id", type: "string", placeholder: "BOT", description: "The bot's id from `bots`. Needs --look." },
      {
        name: "look",
        type: "string",
        placeholder: "JSON",
        description: `The whole new face: \`${LOOK_EXAMPLE}\`. ${LOOK_GUIDE}.`,
      },
    ],
    handler: botSetLook,
  },
]
