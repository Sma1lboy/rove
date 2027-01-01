import { randomUUID } from "node:crypto"
import { statSync } from "node:fs"
import { isAbsolute, relative, resolve } from "node:path"
import { type HookCallback, type Options, createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk"
import { z } from "zod"
import { sendWithFileNews } from "../../../bots/chat-handoff.ts"
import { shareFiles } from "../../../bots/group-files.ts"
import { runMember } from "../../../bots/group-member.ts"
import { groupPages, withGroupPages } from "../../../bots/group-pages.ts"
import { JUDGE_PART, historyText, judgePrompt, readVerdict } from "../../../bots/group-prompt.ts"
import {
  changeMemberSession,
  memberLive,
  openTurns,
  peerNews,
  readMemberSession,
  runsInSession,
  takeWakes,
  takeWants,
  wakeMember,
  wakesLeft,
  watchWants,
} from "../../../bots/group-session.ts"
import { earlierTurns, postBotMessage, readGroup, readThread, readTurn } from "../../../bots/group-store.ts"
import {
  type BotGroup,
  GROUP_FILES,
  type GroupFault,
  type GroupMember,
  groupMentions,
  groupNamed,
} from "../../../bots/group.ts"
import { botEngine } from "../../../bots/session.ts"
import { type BotRecord, botHome, getBot } from "../../../bots/store.ts"
import { chosenMode, headlessModePath } from "../../headless/kept-mode.ts"
import type { HeadlessHost, HeadlessMode } from "../../headless/live.ts"
import { groupTab } from "../../session/group-tab.ts"

export const CHAT_TOOL = "mcp__rove__chat"
const QUOTA = /rate.?limit|usage limit|quota|429|overloaded|credit balance/i
const MEMORY = /^(?:MEMORY\.md|memory[\\/][^\\/]+\.md)$/

const prompt = (me: GroupMember, group: BotGroup) => `
You are ${me.name}, one member of the Rove group chat "${group.name}". Group messages reach you as user turns.
Nobody in the group sees your replies, thinking or tool calls. The only way to say something in the group is the
chat tool; each call posts one finished message, and its files attach files or images you saved in this folder.
Typical run: a short chat to say you are on it when the work will take a while, the work itself, a chat mid-way only
when the owner would want to know, and a chat with the result. Keep messages short and conversational. If you have
nothing to add, do not call chat. While you work, new group messages also arrive attached to your tool results; they are
part of the conversation from then on. Writing @Name in a message wakes that member, so do it only when you need them.
There is no time limit, so run commands in the foreground: a background job does not wake you when it ends.`

function currentMember(groupId: string): { group: BotGroup; me: GroupMember } {
  const group = readThread(groupId).group
  const me = group.members.find((m) => m.taskId === process.env.ROVE_TASK_ID?.trim())
  if (!me) throw new Error("You are no longer a member of this group")
  return { group, me }
}

export const chatDeps = { wakeMember, run: runMember }
const MENTION_HISTORY = 60

function sessionBot(peer: GroupMember): BotRecord | null {
  const bot = getBot(peer.id)
  return bot && bot.taskId === peer.taskId && runsInSession(bot) ? bot : null
}

async function judgeMention(group: BotGroup, me: GroupMember, peer: GroupMember, seq: number, trigger: number) {
  const bot = sessionBot(peer)
  if (!bot) return
  const earlier = historyText(earlierTurns(group.id, seq, true, MENTION_HISTORY), JUDGE_PART)
  const out = await chatDeps
    .run(group, bot, judgePrompt(group, peer, earlier, readTurn(group.id, seq)), { judge: true, seq })
    .catch(() => "")
  if (!readVerdict(out)?.speak) return
  const now = readThread(group.id).group
  const state = readMemberSession(group.id, peer.taskId)
  const fresh = sessionBot(peer)
  if (
    !fresh ||
    !now.members.some((m) => m.taskId === peer.taskId && m.id === peer.id) ||
    memberLive(group.id, peer.taskId)?.working ||
    state.heard?.includes(`${seq}`) ||
    state.wants?.some((w) => w.seq === seq) ||
    !takeWakes(group.id, trigger, 1)
  )
    return
  await chatDeps.wakeMember(now, peer, fresh, { trigger, seq, called: false, from: me.name, mention: true })
}

export async function wakePeers(
  group: BotGroup,
  me: GroupMember,
  text: string,
  seq: number,
): Promise<{ note: string; mentions: Promise<unknown> }> {
  const named = groupMentions(group.members, text).filter((m) => m.taskId !== me.taskId)
  const trigger = readMemberSession(group.id, me.taskId).trigger ?? seq
  const said = groupNamed(group.members, text).filter(
    (m) => m.taskId !== me.taskId && !named.includes(m) && sessionBot(m) && !memberLive(group.id, m.taskId)?.working,
  )
  const take = named.length ? takeWakes(group.id, trigger, named.length) : 0
  const woken: string[] = []
  for (const peer of named.slice(0, take)) {
    const bot = getBot(peer.id)
    if (!bot || !runsInSession(bot)) continue
    await chatDeps.wakeMember(group, peer, bot, { trigger, seq, called: false }).then(
      () => woken.push(peer.name),
      () => {},
    )
  }
  const asked = wakesLeft(group.id, trigger) > 0 ? said : []
  const mentions = Promise.all(asked.map((peer) => judgeMention(group, me, peer, seq, trigger).catch(() => {})))
  const asleep = named.filter((m) => !woken.includes(m.name)).map((m) => m.name)
  const note = [
    woken.length ? ` Woke ${woken.join(", ")}.` : "",
    asleep.length ? ` Did not wake ${asleep.join(", ")} (wake limit for this owner message, or not available).` : "",
    asked.length ? ` ${asked.map((m) => m.name).join(", ")} will decide on their own whether to join in.` : "",
  ].join("")
  return { note, mentions }
}

export function postStatus(groupId: string, status: "failed" | "stopped" | "silent", fault?: GroupFault): void {
  try {
    const { me } = currentMember(groupId)
    postBotMessage(groupId, "", { author: me, status, ...(fault && { fault }) })
  } catch {}
}

function postPages(groupId: string): void {
  try {
    const { me } = currentMember(groupId)
    const last = groupPages(groupId, me.taskId).at(-1)
    if (!last) return
    const text = last.url ?? last.path?.split("/").pop() ?? last.view
    withGroupPages({ groupId, taskId: me.taskId }, text, (pages) =>
      postBotMessage(groupId, text, { author: me }, undefined, undefined, pages),
    )
  } catch {}
}

export const statusFault = (error: string): GroupFault => (QUOTA.test(error) ? "quota" : "engine")

const REMIND =
  "The owner addressed you and you have not posted anything in the group yet. If you have something to say, use the chat tool now; if you choose to stay silent, just end your turn."

const deny = (reason: string) => ({
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
})

export const guardSharedFiles =
  (home: string): HookCallback =>
  async (input) => {
    const given = (input as { tool_input?: { file_path?: unknown } }).tool_input?.file_path
    if (typeof given !== "string") return {}
    const path = resolve(given)
    const mine = relative(resolve(home), path)
    if (mine.startsWith("..") || isAbsolute(mine)) return {}
    if (MEMORY.test(mine))
      return deny(
        "Your memory files are shared with your private chat and your other groups. Save a new memory with `rove api memory-add`, change a line with `rove api memory-edit`, delete a memory with `rove api memory-delete`, or replace a file with `rove api memory-save` (read it with `rove api memory`). They lock the files and never overwrite a newer version.",
      )
    if (
      mine === "SOUL.md" &&
      (input as { tool_name?: string }).tool_name === "Write" &&
      statSync(path, { throwIfNoEntry: false })?.size
    )
      return deny(
        "SOUL.md is shared with your private chat. Change it only when the owner asks, with Edit, which refuses when the file changed since you read it.",
      )
    return {}
  }

export function withNews(output: unknown, news: string): unknown {
  if (typeof output === "string") return `${output}\n\n${news}`
  if (Array.isArray(output)) return [...output, { type: "text", text: news }]
  const stdout = (output as { stdout?: unknown } | null)?.stdout
  if (typeof stdout === "string") return { ...(output as object), stdout: `${stdout}\n\n${news}` }
  return undefined
}

interface Session {
  readonly send: (text: string) => void
  readonly setMode: (mode: HeadlessMode) => Promise<void>
  readonly started: HeadlessMode | null
}

export function groupSessionHooks(groupId: string, host: HeadlessHost) {
  const { group, me } = currentMember(groupId)
  const bot = getBot(me.id)
  let run = randomUUID()
  const calls: string[] = []
  let since = Number.POSITIVE_INFINITY
  let open: number[] = []
  const news: HookCallback = async (input) => {
    const { agent_id, tool_response } = input as { agent_id?: string; tool_response?: unknown }
    if (agent_id || withNews(tool_response, "") === undefined) return {}
    try {
      if (!open.length && readGroup(groupId).seq <= since) return {}
      const got = peerNews(groupId, me, since, open)
      since = got.since
      open = got.open
      return got.news
        ? { hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput: withNews(tool_response, got.news) } }
        : {}
    } catch {
      return {}
    }
  }
  const chat = tool(
    "chat",
    "Post one finished message to the group chat. This is the only way anyone in the group sees what you say.",
    {
      text: z.string().min(1).describe("The whole message, Markdown allowed"),
      reply_to: z.string().optional().describe('Message number to quote, such as "12" or "12.1"'),
      files: z
        .array(z.string())
        .max(GROUP_FILES)
        .optional()
        .describe("Files or images you saved in this folder, to attach"),
    },
    async ({ text, reply_to, files }, extra) => {
      const given = (extra as { _meta?: Record<string, unknown> } | undefined)?._meta?.["claudecode/toolUseId"]
      const call = `${run}:${typeof given === "string" ? given : (calls.shift() ?? randomUUID())}`
      host.update({ typing: false })
      try {
        const { group: now, me: author } = currentMember(groupId)
        const shared = files?.length ? shareFiles(files, process.cwd()) : []
        const posted = withGroupPages({ groupId, taskId: author.taskId }, text, (pages) =>
          postBotMessage(groupId, text.trim(), { author, call }, reply_to, shared, pages),
        )
        changeMemberSession(groupId, author.taskId, (s) => ({ ...s, spoke: true }))
        const woke = posted.again ? "" : (await wakePeers(now, author, text, posted.seq)).note
        return { content: [{ type: "text", text: `Posted as #${posted.seq}.${woke}` }] }
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err)
        return { content: [{ type: "text", text: `Not posted: ${why}` }], isError: true }
      }
    },
  )
  const options: Partial<Options> = {
    mcpServers: { rove: createSdkMcpServer({ name: "rove", version: "1.0.0", tools: [chat] }) },
    allowedTools: [CHAT_TOOL],
    systemPrompt: { type: "preset", preset: "claude_code", append: prompt(me, group) },
    hooks: {
      PreToolUse: [
        {
          matcher: "Write|Edit|MultiEdit|NotebookEdit",
          hooks: [guardSharedFiles(bot ? botHome(bot.id) : process.cwd())],
        },
      ],
      PostToolUse: [{ hooks: [news] }],
    },
  }
  let session: Session | null = null
  let mode: HeadlessMode | null = null
  const turnStart = () => {
    run = randomUUID()
    try {
      since = readGroup(groupId).seq
      open = openTurns(groupId)
    } catch {}
  }
  const chatStarted = (id: string | undefined) => {
    if (id) calls.push(id)
    host.update({ typing: true })
  }
  const followPrivateMode = async (s: Session): Promise<boolean> => {
    const chosen = bot ? chosenMode(headlessModePath(me.taskId, "tab-1"), botHome(bot.id)) : "unreadable"
    const want = chosen === null ? s.started : chosen === "unreadable" ? "default" : chosen
    if (!want || want === mode) return true
    return s.setMode(want).then(
      () => {
        mode = want
        return true
      },
      (err) => {
        host.note(`permission mode not changed, holding group messages: ${err}`)
        return false
      },
    )
  }
  const deliver = (s: Session, text: string): void => {
    if (!bot) return void s.send(text)
    const seat = { botId: bot.id, taskId: me.taskId, tabId: groupTab(groupId) }
    sendWithFileNews(seat, botEngine(bot), text, (said) => s.send(said))
  }
  let pulling = false
  const pull = () => {
    const s = session
    if (!s || pulling) return
    pulling = true
    void followPrivateMode(s)
      .then((ok) => ok && takeWants(groupId, me, (text) => deliver(s, text)))
      .catch((err) => host.note(`group messages not delivered yet, retrying: ${err}`))
      .finally(() => {
        pulling = false
      })
  }
  const ready = (s: Session) => {
    session = s
    mode = s.started
    return watchWants(groupId, me.taskId, pull)
  }
  const turnEnd = (error: string | undefined, sessionId: string, interrupted: boolean) => {
    const now = changeMemberSession(groupId, me.taskId, (s) => ({
      ...s,
      idle: Date.now(),
      ...(sessionId && { native: sessionId }),
    }))
    if (interrupted) postStatus(groupId, "stopped")
    else if (error) postStatus(groupId, "failed", statusFault(error))
    postPages(groupId)
    if (error || interrupted || !now.called || now.spoke) return
    if (!now.reminded) {
      changeMemberSession(groupId, me.taskId, (s) => ({ ...s, reminded: true, woke: Date.now() }))
      session?.send(REMIND)
    } else {
      changeMemberSession(groupId, me.taskId, (s) => ({ ...s, called: undefined }))
      postStatus(groupId, "silent")
    }
  }
  return { options, turnStart, turnEnd, ready, chatStarted }
}
