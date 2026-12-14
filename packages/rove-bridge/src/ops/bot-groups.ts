import { answerGroup, runMember } from "@sma1lboy/rove-core/bots/group-run.ts"
import {
  dissolveGroup,
  earlierTurns,
  listGroups,
  readThread,
  saveGroup,
  startGroupTurn,
} from "@sma1lboy/rove-core/bots/group-store.ts"
import { GROUP_LIMIT, GROUP_MESSAGE_LIMIT, groupMembers } from "@sma1lboy/rove-core/bots/group.ts"
import { BOT_CONNECTOR, getBot } from "@sma1lboy/rove-core/bots/store.ts"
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
    wraps: "readThread: metadata and the latest group turn",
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
    wraps: "startGroupTurn + answerGroup: post once, run only addressed members in order",
    async run(args, { api }) {
      const started = startGroupTurn(
        text(args, "id", 36),
        integer(args, "updated"),
        text(args, "text", GROUP_MESSAGE_LIMIT).trim(),
      )
      void answerGroup(started, (m) => active(api, m.id, m.taskId), groupDeps.run).catch((err) =>
        console.error("Group reply storage failed", err),
      )
      return { seq: started.group.seq }
    },
  },
}
