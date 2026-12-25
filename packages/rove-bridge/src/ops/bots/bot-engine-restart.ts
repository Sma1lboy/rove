import { botEffortLevels } from "@sma1lboy/rove-core/bots/session.ts"
import type { MagpieStatus } from "@sma1lboy/rove-core/engine/core/magpie-bot.ts"
import { headlessLivePath, readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag, text } from "../args.ts"
import type { Args, BridgeApi } from "../types.ts"

const STOP_MS = 5000

export async function stopped(pid: number): Promise<void> {
  process.kill(pid, "SIGTERM")
  for (let waited = 0; waited < STOP_MS; waited += 100) {
    try {
      process.kill(pid, 0)
    } catch {
      return
    }
    await Bun.sleep(100)
  }
}

export function checkBotEffort(engine: string, effort: string | undefined): void {
  if (!effort) return
  const levels = botEffortLevels(engine)
  if (levels.length === 0) throw new BridgeError("BAD_ARGS", `${engine} bots have no effort setting`)
  if (!levels.includes(effort)) throw new BridgeError("BAD_ARGS", `${engine} takes ${levels.join(", ")}, not ${effort}`)
}

export function magpieModel(args: Args, status: MagpieStatus): string {
  const model = text(args, "model", 200)
  if (!status.ready)
    throw new BridgeError("BAD_ARGS", status.reason === "off" ? "The Magpie mod is off" : "Magpie isn't running")
  if (!status.models.some((m) => m.id === model)) throw new BridgeError("BAD_ARGS", `Magpie doesn't offer ${model}`)
  return model
}

export async function restartKeepingConversation(api: BridgeApi, task: string, tab: string): Promise<boolean> {
  const live = readHeadlessLive(headlessLivePath(task, tab))
  if (!live) return false
  await stopped(live.pid)
  await api.verb("tab-revive", [flag("task-id", task), flag("tab", tab), "--restart-exited"])
  return true
}
