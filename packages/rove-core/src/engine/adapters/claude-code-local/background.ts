import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { BackgroundCommand, Message } from "@sma1lboy/rove-core/types/engine.ts"

const STARTED = /with ID: ([\w-]+)\. Output is being written to: (\S+\.output)/
const NOTIFICATION = /<task-notification>[\s\S]*?<\/task-notification>/g
const STOP_TOOLS = new Set(["TaskStop", "KillShell"])

function textOf(output: unknown): string {
  if (typeof output === "string") return output
  if (!Array.isArray(output)) return ""
  return output.map((part) => (isObject(part) && typeof part.text === "string" ? part.text : "")).join("\n")
}

const tag = (xml: string, name: string): string => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)?.[1] ?? ""

export function claudeBackgroundCommands(messages: readonly Message[]): BackgroundCommand[] {
  const calls = new Map<string, { command: string; stops?: string }>()
  const found = new Map<string, BackgroundCommand>()
  const end = (id: string, patch: Partial<BackgroundCommand>) => {
    const cmd = found.get(id)
    if (cmd?.status === "running") found.set(id, { ...cmd, ...patch })
  }
  for (const msg of messages) {
    for (const block of msg.blocks) {
      if (block.type === "tool_call" && isObject(block.input)) {
        const { command, task_id, shell_id } = block.input
        const stops = STOP_TOOLS.has(block.name) ? (task_id ?? shell_id) : undefined
        if (block.name === "Bash" && typeof command === "string") calls.set(block.callId, { command })
        else if (typeof stops === "string") calls.set(block.callId, { command: "", stops })
      } else if (block.type === "tool_result") {
        const call = calls.get(block.callId)
        if (!call || block.isError) continue
        if (call.stops) {
          end(call.stops, { status: "stopped", endedAt: msg.timestamp })
          continue
        }
        const started = STARTED.exec(textOf(block.output))
        if (started?.[1] && started[2])
          found.set(started[1], {
            id: started[1],
            command: call.command,
            outputPath: started[2],
            startedAt: msg.timestamp,
            status: "running",
          })
      } else if (block.type === "text" && msg.role === "user") {
        for (const note of block.text.match(NOTIFICATION) ?? []) {
          const exit = /exit code (\d+)/.exec(tag(note, "summary"))?.[1]
          end(tag(note, "task-id").trim(), {
            status: tag(note, "status").trim() === "completed" ? "completed" : "failed",
            endedAt: msg.timestamp,
            ...(exit === undefined ? {} : { exitCode: Number(exit) }),
          })
        }
      }
    }
  }
  return [...found.values()]
}
