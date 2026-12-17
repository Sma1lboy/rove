import { closeSync, openSync, readSync, realpathSync, statSync } from "node:fs"
import { basename, dirname } from "node:path"
import {
  applyBoard,
  boardWrite,
  readBoard,
  removeBoardItem,
  setBoardDone,
} from "@sma1lboy/rove-core/bots/group-board.ts"
import {
  type MemberWaker,
  abortGroupMember,
  abortGroupTurn,
  answerGroup,
  answerGroupAsk,
  runMember,
} from "@sma1lboy/rove-core/bots/group-run.ts"
import {
  answerMemberAsk,
  groupRuns,
  interruptMember,
  reviveWakes,
  wakeMember,
} from "@sma1lboy/rove-core/bots/group-session.ts"
import {
  GROUP_THREAD_PAGE,
  type StartedTurn,
  cancelQueued,
  dissolveGroup,
  earlierTurns,
  groupGlance,
  listGroups,
  postGroup,
  readMessage,
  readOwnerLook,
  readThread,
  readThreads,
  saveGroup,
  saveOwnerLook,
  stopGroupTurn,
  takeQueued,
  threadTurns,
} from "@sma1lboy/rove-core/bots/group-store.ts"
import {
  GROUP_CALLS,
  GROUP_FILES,
  GROUP_LIMIT,
  GROUP_MESSAGE_LIMIT,
  GROUP_TEXT_FILE_BYTES,
  GROUP_TURN_MS,
  type GroupFile,
  groupBusy,
  groupMembers,
  interrupts,
} from "@sma1lboy/rove-core/bots/group.ts"
import { BOT_CONNECTOR, botLook, getBot, readBotFile } from "@sma1lboy/rove-core/bots/store.ts"
import { promptAttachmentsDir } from "@sma1lboy/rove-core/env.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { BridgeError } from "../../transport/protocol.ts"
import { taskId, text } from "../args.ts"
import type { Args, BridgeApi, OpTable } from "../types.ts"

export const groupDeps = {
  run: runMember,
  budget: { calls: GROUP_CALLS, ms: GROUP_TURN_MS },
  wake: wakeMember as MemberWaker | undefined,
}

function integer(args: Args, key: string) {
  const n = args[key]
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) throw new BridgeError("BAD_ARGS", key)
  return n
}

async function active(api: BridgeApi, id: string, taskId: string) {
  const bot = getBot(id)
  if (!bot || bot.taskId !== taskId || api.machineOf?.(taskId)) return null
  const { task } = await api.rpc<{ task?: SerializedTask }>("task.get", { taskId })
  return task?.id === taskId && task.connector === BOT_CONNECTOR && !task.archived && !task.deletion ? bot : null
}

const KINDS: Record<string, GroupFile["kind"]> = { png: "image", jpg: "image", gif: "image", webp: "image", pdf: "pdf" }

function textLike(path: string, bytes: number): boolean {
  if (bytes > GROUP_TEXT_FILE_BYTES) return false
  const buf = Buffer.alloc(Math.min(bytes, 8192))
  const fd = openSync(path, "r")
  try {
    readSync(fd, buf, 0, buf.length, 0)
  } finally {
    closeSync(fd)
  }
  if (buf.includes(0)) return false
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf, { stream: true })
    return true
  } catch {
    return false
  }
}

function groupFiles(args: Args): GroupFile[] | undefined {
  const list = args.files
  if (list === undefined) return undefined
  if (!Array.isArray(list) || list.length > GROUP_FILES) throw new BridgeError("BAD_ARGS", "files")
  let root: string
  try {
    root = realpathSync(promptAttachmentsDir())
  } catch {
    throw new BridgeError("BAD_ARGS", "Attachment missing")
  }
  return list.map((entry) => {
    const given = typeof entry === "string" ? { path: entry } : entry
    if (!given || typeof given !== "object") throw new BridgeError("BAD_ARGS", "files")
    let path: string
    try {
      path = realpathSync(text(given, "path", 4096))
    } catch {
      throw new BridgeError("BAD_ARGS", "Attachment missing")
    }
    const stat = statSync(path)
    if (dirname(path) !== root || !stat.isFile() || !/^attach-/.test(basename(path)))
      throw new BridgeError("BAD_ARGS", "Not an uploaded attachment")
    const bytes = stat.size
    const ext = /\.([A-Za-z0-9]{1,10})$/.exec(path)?.[1]?.toLowerCase() ?? ""
    const kind = KINDS[ext] ?? (textLike(path, bytes) ? "text" : "file")
    const name = typeof given.name === "string" && given.name.trim() ? given.name.trim().slice(0, 100) : basename(path)
    return { name, path, kind, bytes }
  })
}

const REF = /^[1-9]\d{0,8}(?:\.[1-9]\d{0,3})?$/

export function ref(args: Args, key: string): string | undefined {
  const value = args[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== "string" || !REF.test(value)) throw new BridgeError("BAD_ARGS", key)
  return value
}

const ROLE_HEAD = /what i am for|what i do|my role|role|职责|负责|干什么|做什么|用途/i
const SKIP_HEAD = /boundar|how i talk|边界|说话|语气|规则/i
const SELF_LINE =
  /^(?:(?:I am|I'm|我是|我叫)\s*\S{1,24}|I work for one person, on their machine|我只为你?一个人工作[^。]*)[.。]$/i
const sentences = (para: string): string[] => para.split(/(?<=[.。!！?？])\s*/)

export function soulRole(soul: string): string {
  const sections: { head: string; paras: string[] }[] = [{ head: "", paras: [] }]
  let para: string[] = []
  const flush = () => {
    if (para.length) sections.at(-1)?.paras.push(para.join(" "))
    para = []
  }
  for (const raw of soul.split("\n")) {
    const line = raw.trim()
    if (/^#{1,6}\s/.test(line)) {
      flush()
      sections.push({ head: line.replace(/^#+\s*/, ""), paras: [] })
    } else if (!line) flush()
    else para.push(line.replace(/^[-*]\s+/, ""))
  }
  flush()
  const first =
    sentences(sections.find((s) => ROLE_HEAD.test(s.head) && s.paras.length)?.paras[0] ?? "")[0] ||
    sections
      .filter((s) => !SKIP_HEAD.test(s.head))
      .flatMap((s) => s.paras.flatMap(sentences))
      .find((line) => line.trim() && !SELF_LINE.test(line.trim())) ||
    ""
  const flat = first.replace(/\s+/g, " ").trim()
  return flat.length > 120 ? `${flat.slice(0, 120)}…` : flat
}

function soulLine(id: string): string {
  try {
    return soulRole(readBotFile(id, "SOUL.md"))
  } catch {
    return ""
  }
}

function answer(api: BridgeApi, started: StartedTurn): void {
  void answerGroup(started, (m) => active(api, m.id, m.taskId), groupDeps.run, groupDeps.budget, groupDeps.wake)
    .then(() => drain(api, started.group.id))
    .catch((err) => console.error("Group reply storage failed", err))
}

function halt(id: string): void {
  const { turn } = readThread(id)
  if (!turn || !groupBusy(turn)) return
  try {
    stopGroupTurn(id, turn.seq)
  } catch {}
  abortGroupTurn(id, turn.seq)
}

function drain(api: BridgeApi, id: string): void {
  const next = takeQueued(id)
  if (next) answer(api, next)
}

export const groupOps: OpTable = {
  "bots.groups": {
    kind: "read",
    destructive: false,
    wraps:
      "listGroups: group names, membership, the latest line with who said it, and whether a reply is being written",
    async run() {
      return { groups: listGroups().map((group) => ({ ...group, ...groupGlance(group) })) }
    },
  },
  "bots.groupSave": {
    kind: "write",
    destructive: false,
    wraps: "saveGroup: create or edit a conversation of local, visible bots",
    async run(args, { api }) {
      const ids = args.members
      if (!Array.isArray(ids) || ids.length < 2 || ids.length > GROUP_LIMIT)
        throw new BridgeError("BAD_ARGS", "Choose two to six bots")
      const members = await Promise.all(
        ids.map(async (entry) => {
          if (!entry || typeof entry !== "object") throw new BridgeError("BAD_ARGS", "Invalid member")
          const id = text(entry, "id", 32)
          const token = taskId(entry)
          const bot = await active(api, id, token)
          if (!bot) throw new BridgeError("NOT_FOUND", "Bot unavailable")
          return { id, taskId: token, name: bot.name }
        }),
      )
      if (new Set(members.map((m) => m.taskId)).size !== members.length)
        throw new BridgeError("BAD_ARGS", "Duplicate bot")
      const edit = args.id === undefined ? undefined : { id: text(args, "id", 36), updated: integer(args, "updated") }
      return saveGroup(text(args, "name", 100).trim(), groupMembers(members), edit)
    },
  },
  "bots.groupDelete": {
    kind: "write",
    destructive: true,
    wraps: "dissolveGroup: close a group; its bots, their private chats and saved turns stay",
    async run(args) {
      dissolveGroup(text(args, "id", 36), integer(args, "updated"))
      return { ok: true }
    },
  },
  "bots.groupRead": {
    kind: "read",
    destructive: false,
    wraps: "readThread: metadata, the latest group turn and waiting messages",
    async run(args) {
      const thread = readThread(text(args, "id", 36))
      reviveWakes(thread.group, (m) => getBot(m.id) ?? null)
      const runs = groupRuns(thread.group)
      return runs.length ? { ...thread, runs } : thread
    },
  },
  "bots.groupHistory": {
    kind: "read",
    destructive: false,
    wraps: "earlierTurns: one page of earlier messages in a group",
    async run(args) {
      return { turns: earlierTurns(text(args, "id", 36), integer(args, "before")) }
    },
  },
  "bots.groupSend": {
    kind: "write",
    destructive: false,
    wraps:
      "postGroup + answerGroup: post once; called bots answer and the others judge whether to join; with queue, wait behind a reply, and a short halt (wait, stop, 等等) stops that reply first",
    async run(args, { api }) {
      const files = groupFiles(args)
      const post = { text: text(args, "text", GROUP_MESSAGE_LIMIT).trim(), ...(files && { files }) }
      let started: ReturnType<typeof postGroup>
      try {
        started = postGroup(text(args, "id", 36), integer(args, "updated"), post, args.queue === true, {
          replyTo: ref(args, "replyTo"),
          thread: ref(args, "thread"),
        })
      } catch (err) {
        if (err instanceof Error && /not found/.test(err.message)) throw new BridgeError("BAD_ARGS", err.message)
        throw err
      }
      if ("queued" in started) {
        if (interrupts(post.text)) halt(text(args, "id", 36))
        return started
      }
      answer(api, started)
      return { seq: started.group.seq }
    },
  },
  "bots.groupCancel": {
    kind: "write",
    destructive: false,
    wraps: "cancelQueued: drop one waiting message before it is sent",
    async run(args) {
      cancelQueued(text(args, "id", 36), text(args, "queued", 36))
      return { ok: true }
    },
  },
  "bots.groupResume": {
    kind: "write",
    destructive: false,
    wraps:
      "takeQueued: after a restart cut a reply short, the owner sends the oldest waiting message; a changed group holds it back",
    async run(args, { api }) {
      const started = takeQueued(text(args, "id", 36))
      if (started) answer(api, started)
      return { seq: started?.group.seq ?? null }
    },
  },
  "bots.groupStop": {
    kind: "write",
    destructive: false,
    wraps: "stopGroupTurn + abortGroupTurn: the running engine call is killed and nothing after it runs",
    async run(args) {
      const id = text(args, "id", 36)
      const seq = integer(args, "seq")
      if (args.member !== undefined) {
        const member = taskId(args, "member")
        if (await interruptMember(id, member, seq)) return { ok: true }
        if (!abortGroupMember(id, seq, member)) throw new BridgeError("BAD_ARGS", "Nothing to stop")
        return { ok: true }
      }
      stopGroupTurn(id, seq)
      abortGroupTurn(id, seq)
      return { ok: true }
    },
  },
  "bots.groupAnswer": {
    kind: "write",
    destructive: false,
    wraps:
      "answerGroupAsk: the owner answers the approval or question a bot's group reply is waiting on, by group, message, bot and question id; deny always declines; a question that is no longer open, or another option it does not offer, is refused (BAD_ARGS) and nothing is sent",
    async run(args) {
      const id = text(args, "id", 36)
      const seq = integer(args, "seq")
      const member = taskId(args, "member")
      const askId = text(args, "askId", 200)
      const key = text(args, "key", 200)
      if (!answerMemberAsk(id, member, askId, key) && !answerGroupAsk(id, seq, member, askId, key))
        throw new BridgeError("BAD_ARGS", "That question is no longer open.")
      return { ok: true }
    },
  },
  "bots.ownerLook": {
    kind: "read",
    destructive: false,
    wraps: "readOwnerLook: the face the owner picked for themself in group chats; no look means the default face",
    async run() {
      const look = readOwnerLook()
      return look ? { look } : {}
    },
  },
  "bots.ownerLookSet": {
    kind: "write",
    destructive: false,
    wraps: "saveOwnerLook: the owner's own hair, hair colour and accessories; a null look brings the default face back",
    async run(args) {
      try {
        saveOwnerLook(args.look === null ? null : botLook(args.look))
      } catch (err) {
        throw new BridgeError("BAD_ARGS", `look: ${err instanceof Error ? err.message : String(err)}`)
      }
      return {}
    },
  },
  "bots.groupInfo": {
    kind: "read",
    destructive: false,
    wraps: "the first line of each member's SOUL.md, for the member list; nothing else of the bot",
    async run(args) {
      const { group } = readThread(text(args, "id", 36))
      return { members: group.members.map((m) => ({ taskId: m.taskId, role: soulLine(m.id) })) }
    },
  },
  "bots.groupThreads": {
    kind: "read",
    destructive: false,
    wraps: "readThreads: the group's threads, newest first, each with its root message",
    async run(args) {
      const id = text(args, "id", 36)
      const all = readThreads(id)
      const threads = Object.entries(all)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, 30)
        .flatMap(([root, t]) => {
          const msg = readMessage(id, root)
          return msg ? [{ root, quote: msg.quote, count: t.seqs.length, at: t.at }] : []
        })
      return { threads }
    },
  },
  "bots.groupThreadRead": {
    kind: "read",
    destructive: false,
    wraps: "threadTurns: one thread's root message and its replies",
    async run(args) {
      const id = text(args, "id", 36)
      const root = ref(args, "root") ?? ""
      const msg = readMessage(id, root)
      if (!msg) throw new BridgeError("BAD_ARGS", "Thread not found")
      const before = args.before === undefined ? Number.POSITIVE_INFINITY : integer(args, "before")
      const after = args.after === undefined ? undefined : integer(args, "after")
      return { root, quote: msg.quote, turns: threadTurns(id, root, before, GROUP_THREAD_PAGE, after) }
    },
  },
  "bots.boardRead": {
    kind: "read",
    destructive: false,
    wraps: "readBoard: the group's shared board",
    async run(args) {
      return readBoard(readThread(text(args, "id", 36)).group.id)
    },
  },
  "bots.boardAdd": {
    kind: "write",
    destructive: false,
    wraps:
      "applyBoard: the owner adds a point, todo, decision or link, optionally from a message; an open item with the same words is returned instead of written twice",
    async run(args) {
      const id = text(args, "id", 36)
      const write = boardWrite(args.kind, args.text, args.url)
      if (!write) throw new BridgeError("BAD_ARGS", "Board item")
      const from = ref(args, "from")
      if (from && !readMessage(id, from)) throw new BridgeError("BAD_ARGS", "Message not found")
      const { added, same } = applyBoard(id, [write], { kind: "owner" }, from)
      if (!added.length && !same.length) throw new BridgeError("BAD_ARGS", "Board full")
      return added.length ? { id: added[0] } : { id: same[0], same: true }
    },
  },
  "bots.boardDone": {
    kind: "write",
    destructive: false,
    wraps: "setBoardDone: tick or untick a todo",
    async run(args) {
      setBoardDone(text(args, "id", 36), text(args, "item", 12), args.done === true)
      return { ok: true }
    },
  },
  "bots.boardRemove": {
    kind: "write",
    destructive: true,
    wraps: "removeBoardItem: the owner removes one board item",
    async run(args) {
      removeBoardItem(text(args, "id", 36), text(args, "item", 12))
      return { ok: true }
    },
  },
}
