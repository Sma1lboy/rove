import { readBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { deleteRole, listRoles, saveRole, soulPurpose } from "@sma1lboy/rove-core/bots/roles.ts"
import { listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { optText, taskId, text } from "../args.ts"
import type { OpTable } from "../types.ts"

function guarded<T>(work: () => T): T {
  try {
    return work()
  } catch (err) {
    throw new BridgeError("BAD_ARGS", err instanceof Error ? err.message : String(err))
  }
}

export const roleOps: OpTable = {
  "bots.roles": {
    kind: "read",
    destructive: false,
    wraps:
      "listRoles: the owner's own bot roles from bots/.roles.json, each a name and a purpose text and nothing else",
    async run() {
      return guarded(() => ({ roles: listRoles() }))
    },
  },

  "bots.rolePurpose": {
    kind: "read",
    destructive: false,
    wraps:
      "soulPurpose: only the purpose part of SOUL.md of the bot whose pinned session is the task (the text under its What I am for heading, or the Chinese headings a bot writes for it), to offer as a role. An unrecognised SOUL.md gives an empty purpose; MEMORY.md and every other file are not read",
    async run(args) {
      const id = taskId(args)
      const bot = listBots().find((row) => row.taskId === id)
      if (!bot) throw new BridgeError("NOT_FOUND", `task ${id} is not a bot's session`)
      const found = soulPurpose(readBotFile(bot.id, "SOUL.md"))
      return { name: bot.name, purpose: found?.text ?? "", heading: found?.heading ?? null }
    },
  },

  "bots.roleSave": {
    kind: "write",
    destructive: false,
    wraps:
      "saveRole: keep a name and a purpose text as a role to start new bots from, or with `id` replace that role. Only the file is written: no bot, session, routine or engine is touched, and bots already made from the role stay as they are",
    async run(args) {
      const input = { id: optText(args, "id", 32), name: text(args, "name", 80), purpose: text(args, "purpose", 8000) }
      return guarded(() => ({ role: saveRole(input), roles: listRoles() }))
    },
  },

  "bots.roleDelete": {
    kind: "write",
    destructive: true,
    wraps: "deleteRole: forget one role. Bots made from it keep their purpose and everything else",
    async run(args) {
      const id = text(args, "id", 32)
      return guarded(() => ({ roles: deleteRole(id) }))
    },
  },
}
