import { closeSync, openSync, readSync, realpathSync, statSync } from "node:fs"
import { basename, dirname } from "node:path"
import { answerGroup, runMember } from "@sma1lboy/rove-core/bots/group-run.ts"
import {
  type StartedTurn,
  cancelQueued,
  dissolveGroup,
  earlierTurns,
  listGroups,
  postGroup,
  readThread,
  saveGroup,
  stopGroupTurn,
  takeQueued,
} from "@sma1lboy/rove-core/bots/group-store.ts"
import {
  GROUP_FILES,
  GROUP_LIMIT,
  GROUP_MESSAGE_LIMIT,
  GROUP_ROUNDS,
  GROUP_TEXT_FILE_BYTES,
  type GroupFile,
  groupMembers,
} from "@sma1lboy/rove-core/bots/group.ts"
import { BOT_CONNECTOR, getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { promptAttachmentsDir } from "@sma1lboy/rove-core/env.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { BridgeError } from "../protocol.ts"
import { taskId, text } from "./args.ts"
import type { Args, BridgeApi, OpTable } from "./types.ts"

export const groupDeps = { run: runMember }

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

function rounds(args: Args) {
  if (args.rounds === undefined) return undefined
  const n = integer(args, "rounds")
  if (n > GROUP_ROUNDS) throw new BridgeError("BAD_ARGS", "rounds")
  return n === 1 ? undefined : n
}

function answer(api: BridgeApi, started: StartedTurn): void {
  void answerGroup(started, (m) => active(api, m.id, m.taskId), groupDeps.run)
    .then(() => drain(api, started.group.id))
    .catch((err) => console.error("Group reply storage failed", err))
}

function drain(api: BridgeApi, id: string): void {
  const next = takeQueued(id)
  if (next) answer(api, next)
}

export const groupOps: OpTable = {
  "bots.groups": {
    kind: "read",
    destructive: false,
    wraps: "listGroups: group names and membership without transcripts",
    async run() {
      return { groups: listGroups() }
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
      return readThread(text(args, "id", 36))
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
    wraps: "postGroup + answerGroup: post once, run only addressed members in order; with queue, wait behind a reply",
    async run(args, { api }) {
      const files = groupFiles(args)
      const many = rounds(args)
      const post = {
        text: text(args, "text", GROUP_MESSAGE_LIMIT).trim(),
        ...(files && { files }),
        ...(many && { rounds: many }),
      }
      const started = postGroup(text(args, "id", 36), integer(args, "updated"), post, args.queue === true)
      if ("queued" in started) return started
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
    wraps: "stopGroupTurn: replies not yet started in this turn are skipped",
    async run(args) {
      stopGroupTurn(text(args, "id", 36), integer(args, "seq"))
      return { ok: true }
    },
  },
}
