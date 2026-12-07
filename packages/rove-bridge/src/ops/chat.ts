import { BOT_FILES, listBots, readBotFile, writeBotFile } from "@sma1lboy/rove-core/bots/store.ts"
import {
  SDK_MODES,
  readSdkLive,
  sdkControlPath,
  sdkLivePath,
  sendSdkControl,
} from "@sma1lboy/rove-core/engine/claude-code-local/sdk-live.ts"
import { slashCommands } from "@sma1lboy/rove-core/engine/slash-commands.ts"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { BridgeError } from "../protocol.ts"
import { flag, oneOf, optText, tabId, taskId, text } from "./args.ts"
import type { Args, OpTable } from "./types.ts"

const FILE_MAX = 256 * 1024

function botOf(args: Args): string {
  const id = taskId(args)
  const bot = listBots().find((row) => row.taskId === id)
  if (!bot) throw new BridgeError("NOT_FOUND", `task ${id} is not a bot's session`)
  return bot.id
}

export const chatOps: OpTable = {
  "commands.list": {
    kind: "read",
    destructive: false,
    wraps:
      "slashCommands(protocol, worktree): the engine's built-in slash commands plus the commands and skills on disk for the task's directory",
    async run(args, { api }) {
      const id = taskId(args)
      const got = await api
        .verb<{ task: { worktreePath?: string | null } }>("get-task", [flag("task-id", id)])
        .catch(() => null)
      const cwd = got?.task.worktreePath
      const here = cwd && !api.machineOf?.(id) && !isRemoteWorkspace(cwd) ? { cwd } : {}
      return { commands: slashCommands(optText(args, "protocol", 32), here) }
    },
  },

  "live.control": {
    kind: "write",
    destructive: false,
    wraps:
      "sendSdkControl: answer the open question of a headless Claude session, or switch its permission mode (the session's runner reads the line)",
    async run(args) {
      const task = taskId(args)
      const tab = tabId(args)
      if (!readSdkLive(sdkLivePath(task, tab))) throw new BridgeError("NOT_FOUND", "no headless session on this tab")
      const control =
        oneOf(args, "op", ["answer", "mode"]) === "mode"
          ? ({ op: "mode", mode: oneOf(args, "mode", SDK_MODES) } as const)
          : ({ op: "answer", id: text(args, "id", 200), key: text(args, "key", 40) } as const)
      sendSdkControl(sdkControlPath(task, tab), control)
      return {}
    },
  },

  "bots.files": {
    kind: "read",
    destructive: false,
    wraps: "readBotFile: SOUL.md and MEMORY.md of the bot whose pinned session is the task",
    async run(args) {
      const bot = botOf(args)
      return { files: Object.fromEntries(BOT_FILES.map((file) => [file, readBotFile(bot, file)])) }
    },
  },

  "bots.fileSave": {
    kind: "write",
    destructive: false,
    wraps: "writeBotFile: replace SOUL.md or MEMORY.md of the bot whose pinned session is the task",
    async run(args) {
      const body = args.text
      if (typeof body !== "string" || body.length > FILE_MAX)
        throw new BridgeError("BAD_ARGS", `text must be a string of at most ${FILE_MAX} characters`)
      writeBotFile(botOf(args), oneOf(args, "file", BOT_FILES), body)
      return {}
    },
  },
}
