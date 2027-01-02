import { statSync } from "node:fs"
import { OWNER_BACK, cronAt } from "@sma1lboy/rove-daemon/daemon/automations/automation-event-contracts.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"
import type { DaemonRpc } from "../../client/daemon-session.ts"
import { headlessLivePath, readHeadlessLive } from "../../engine/headless/live.ts"
import { roveCliInvocation } from "../../lib/node/process/invocation.ts"
import { quoteShellArg } from "../../lib/pure/shell-command.ts"
import { readTabsSnapshot } from "../../tabs/tab-snapshot.ts"
import { editMemory, readMemory } from "../bot-files.ts"
import { BOT_QUIET } from "../quiet.ts"
import { type LineEdit, OPEN_TOPIC, changeLine } from "./memory-lines.ts"
import { UNFINISHED } from "./unfinished-rules.ts"

export const QUIET_MS = 60 * 60_000
export const PRESENT_MS = 15 * 60_000
const APART_MS = 5 * 60_000
const MAX_ASKS = 2

export const unfinishedPrompt = (cli: string): string =>
  `${UNFINISHED}Nobody wrote this and the owner does not see it. They are using Rove now. Read \`memory/open.md\` and look at each thing in it that you did not bring up today and has no later day set. Remove a line that is done, published or no longer wanted (\`${cli} api memory-edit --topic open --old "<a part only that line has>" --new ""\`). Is one of the rest what the owner was mainly busy with, or does it hold them up? If not, reply with exactly ${BOT_QUIET} and nothing else: a small thing can wait for another time. If so, first run \`${cli} api memory-add --topic open --asked --text "<that line without its bracket>"\` for each thing you will bring up. When one answers \`"say":false\`, leave that one out. Then bring it up here in one ordinary chat message, as yourself: \`SOUL.md\` says who you are and how you talk. You work with this person every day and it crossed your mind; carry on from what the two of you last said about it. One or two sentences about the thing itself: a detail in it, what you think of it, or where you left it, with its link sitting in the sentence where its name would be. Talk to them about it, the way you talk about something you both already know; do not retell what it says. Leave it there: no question, no question tool, no options to pick. They may answer or not, both are fine. It is not a status do not list what is finished, what it is waiting for and what they should decide. Three others, about other things, only to show how loose it can be; take neither their words nor their shape: 「那篇 essay 我改完放着了，开头那段我自己挺满意，你有空瞄一眼。」 「你下午说的那个小样还停在选配色那儿，我先没往下做。」 "That invoice email is still sitting in drafts, by the way. I took the apology out, you did nothing wrong." Say yours over to yourself first: if a help desk or a project report could have written it, put it the way you would say it out loud. That message is all they see: write nothing while you look things up. Never say it is a reminder, or that they were away. Do not use \`notify\`. Never go on, publish or send before they answer. AGENTS.md, Unfinished things, says what to do with an answer.`

const STAMP = /\s*\(since [^()]*\)\s*$/
const LEFT_IN = /; left in \[[^\]]*\]\(rove:\/\/session\/[^)]*\)/
const two = (n: number): string => String(n).padStart(2, "0")
export const dayOf = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}
const minute = (at: number): string => `${dayOf(at)} ${two(new Date(at).getHours())}:${two(new Date(at).getMinutes())}`

export function parseAt(text: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)$/.exec(text.trim())
  if (!m) return null
  const [y = 0, mo = 0, d = 0, h = 0, mi = 0] = m.slice(1).map(Number)
  const at = new Date(y, mo - 1, d, h, mi)
  return at.getMonth() === mo - 1 && at.getDate() === d && h < 24 && mi < 60 ? at.getTime() : null
}

const what = (line: string): string =>
  line
    .replace(STAMP, "")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/\s+/g, " ")
    .trim()

interface OpenLine {
  readonly since: number | null
  readonly asked: number
  readonly askedOn: string | null
  readonly from: number | null
}

function readLine(line: string): OpenLine {
  const stamp = STAMP.exec(line)?.[0] ?? ""
  const at = (re: RegExp) => parseAt(re.exec(stamp)?.[1] ?? "")
  return {
    since: at(/since ([\d-]+ [\d:]+)/),
    asked: Number(/asked (\d+)/.exec(stamp)?.[1] ?? 0),
    askedOn: /asked \d+ on (\d{4}-\d\d-\d\d)/.exec(stamp)?.[1] ?? null,
    from: at(/not before ([\d-]+ [\d:]+)/),
  }
}

const isOpen = (line: string): boolean =>
  /^\s*[-*+]\s+\S/.test(line) || (/^[^\s#<]/.test(line) && /[\p{L}\p{N}]/u.test(line))

const openLines = (text: string): string[] => text.split("\n").filter(isOpen)

export const dateOpen = (text: string, at: number): string =>
  text
    .split("\n")
    .map((line) => {
      const { since, asked, from } = readLine(line)
      return !isOpen(line) || since !== null || asked > 0 || from !== null
        ? line
        : `- ${what(line)} (since ${minute(at)}; asked 0)`
    })
    .join("\n")

const nextDue = (text: string): number =>
  Math.min(
    ...openLines(text)
      .map(readLine)
      .filter((line) => line.asked < MAX_ASKS)
      .map(({ since, from, asked, askedOn }) => {
        if (from !== null) return from
        const quiet = (since ?? 0) + QUIET_MS
        if (asked === 0 || !askedOn) return quiet
        const [year = 0, month = 1, date = 1] = askedOn.split("-").map(Number)
        return Math.max(quiet, new Date(year, month - 1, date + 1, 0, 0, 0, 0).getTime())
      }),
  )

export const stillOpen = (text: string): boolean => openLines(text).some((line) => readLine(line).asked < MAX_ASKS)

export const dueNow = (text: string, now: number): boolean =>
  openLines(text).some((line) => {
    const { since, asked, askedOn, from } = readLine(line)
    if (asked >= MAX_ASKS || askedOn === dayOf(now)) return false
    return from !== null ? from <= now : since === null || now - since >= QUIET_MS
  })

export const dueByDate = (text: string, now: number): boolean =>
  openLines(text).some((line) => {
    const { from } = readLine(line)
    return from !== null && from <= now && dueNow(line, now)
  })

export const namedTimes = (text: string): number[] => openLines(text).flatMap((line) => readLine(line).from ?? [])

export function noteOpen(
  text: string,
  entry: string,
  now: number,
  opts: { readonly at?: number; readonly asked?: boolean } = {},
): string {
  const name = what(entry.replace(/\n+/g, " "))
  if (!name) throw new Error("nothing to add")
  const lines = dateOpen(text, now)
    .split("\n")
    .filter((line) => line.trim())
  const at = lines.findIndex((line) => what(line) === name)
  const old = at < 0 ? null : readLine(lines[at] as string)
  if (opts.asked && !old) throw new Error("no line in memory/open.md has that text; read it with `memory --topic open`")
  const stamp =
    opts.asked && old
      ? `since ${minute(old.since ?? now)}; asked ${old.askedOn === dayOf(now) ? old.asked : old.asked + 1} on ${minute(now)}`
      : `since ${minute(now)}${opts.at !== undefined ? `; not before ${minute(opts.at)}` : ""}; asked 0`
  const next = `- ${name} (${stamp})`
  if (at < 0) lines.push(next)
  else lines[at] = next
  return `${lines.join("\n")}\n`
}

export const editOpen = (text: string, old: string, next: string): LineEdit =>
  changeLine(text, old, next, what, (was, to) => {
    const name = what(to.replace(/\n+/g, " "))
    const from = LEFT_IN.exec(was)?.[0] ?? ""
    return `- ${name}${name.includes(from) ? "" : from}${STAMP.exec(was)?.[0] ?? ""}`
  })

export const unask = (text: string, since: number): string =>
  text
    .split("\n")
    .map((line) => {
      const stamp = STAMP.exec(line)?.[0] ?? ""
      const [, count, at = ""] = /asked (\d+) on ([\d-]+ [\d:]+)/.exec(stamp) ?? []
      if (!Number(count) || (parseAt(at) ?? 0) < Math.floor(since / 60_000) * 60_000) return line
      return line.slice(0, -stamp.length) + stamp.replace(/asked \d+ on [^);]+/, `asked ${Number(count) - 1}`)
    })
    .join("\n")

interface Reminder {
  readonly id: string
  readonly enabled: boolean
  readonly schedule?: string
  readonly nextRunAt?: string
  readonly target?: { readonly taskId: string }
  readonly eventTriggers?: readonly { readonly filter?: { readonly event?: string } }[]
}

export const botTab = (taskId: string): string =>
  canonicalEngineTab(readTabsSnapshot(taskId)?.tabs ?? [])?.id ?? "tab-1"

export const nudging = (taskId: string): boolean =>
  readHeadlessLive(headlessLivePath(taskId, botTab(taskId)))?.nudge === true

const isReminder = (row: Reminder): boolean => !!row.eventTriggers?.some((t) => t.filter?.event === OWNER_BACK)

type Rpc = Pick<DaemonRpc, "request">
interface BotLike {
  readonly id: string
  readonly name: string
  readonly taskId?: string
}

const reminderRun = (bot: BotLike) => ({
  precheck: {
    command: [...roveCliInvocation({ sameInstall: true }), "bot", "due", bot.id]
      .map((arg) => quoteShellArg(arg))
      .join(" "),
    timeoutSeconds: 60,
  },
  prompt: unfinishedPrompt("rove"),
})

async function reminderOf(client: Rpc, bot: BotLike): Promise<Reminder | undefined> {
  const { automations } = await client.request<{ automations: Reminder[] }>("automation.list", {})
  return automations.find((row) => isReminder(row) && row.target?.taskId === bot.taskId)
}

export async function remind(client: Rpc, bot: BotLike, text: string, at?: number): Promise<void> {
  if (!bot.taskId) return
  const { automations } = await client.request<{ automations: Reminder[] }>("automation.list", {})
  const reminders = automations.filter(isReminder)
  const mine = reminders.find((row) => row.target?.taskId === bot.taskId)
  if (!stillOpen(text)) {
    if (mine) await client.request("automation.delete", { id: mine.id })
    return
  }
  const taken = reminders.flatMap((row) => (row !== mine && row.nextRunAt ? [Date.parse(row.nextRunAt)] : []))
  let when = Math.max(at ?? (mine ? nextDue(text) : Date.now() + QUIET_MS), Date.now() + 60_000)
  while (taken.some((t) => Math.abs(t - when) < APART_MS)) when += APART_MS
  const schedule = cronAt(when)
  if (mine) {
    if (mine.schedule === schedule) return
    await client.request("automation.update", { id: mine.id, schedule })
    return
  }
  await client.request("automation.create", {
    name: `${bot.name}: unfinished things`,
    schedule,
    eventTriggers: [{ kind: "local", filter: { event: OWNER_BACK } }],
    target: {
      kind: "existing-tab",
      taskId: bot.taskId,
      tabId: botTab(bot.taskId),
    },
    ...reminderRun(bot),
  })
}

export async function moveReminder(client: Rpc, bot: BotLike, at: number): Promise<void> {
  const mine = await reminderOf(client, bot)
  if (mine) await client.request("automation.update", { id: mine.id, schedule: cronAt(at) })
}

export async function settleReminder(client: Rpc, bot: BotLike): Promise<void> {
  const { path, text } = readMemory(bot.id, OPEN_TOPIC)
  if (!bot.taskId || !text.trim()) return
  const undated = dateOpen(text, 0) !== text
  const dated = undated
    ? editMemory(bot.id, OPEN_TOPIC, (now) => dateOpen(now, Math.min(statSync(path).mtimeMs, Date.now()))).text
    : text
  const mine = await reminderOf(client, bot)
  if (mine) {
    await client.request("automation.update", { id: mine.id, ...reminderRun(bot) })
    await client.request("attention.dismissRoutine", { automationId: mine.id })
  }
  await remind(client, bot, dated, undated || !mine ? nextDue(dated) : undefined)
}
