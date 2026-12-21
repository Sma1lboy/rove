import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { ContentBlock } from "@sma1lboy/rove-core/types/content.ts"

export function completedTools(payload: unknown): ContentBlock[] {
  if (!isObject(payload) || payload.type !== "item_completed" || !isObject(payload.item)) return []
  const item = payload.item
  const id = item.id
  if (typeof id !== "string" || !id) return []
  const declined = item.status === "declined"
  const isError = declined || item.status === "failed" || (typeof item.exit_code === "number" && item.exit_code !== 0)
  const pair = (callId: string, name: string, input: unknown, output: unknown): ContentBlock[] => [
    { type: "tool_call", callId, name, input },
    { type: "tool_result", callId, output, isError, ...(declined ? { declined } : {}) },
  ]
  if (item.type === "CommandExecution" && Array.isArray(item.command)) {
    const argv = item.command
    const command = argv.length === 3 && /^-[a-z]*c$/.test(argv[1]) ? argv[2] : argv.join(" ")
    return pair(id, "Bash", { command, cwd: item.cwd, exit_code: item.exit_code }, item.aggregated_output)
  }
  if (item.type !== "FileChange" || !isObject(item.changes)) return []
  const files = Object.entries(item.changes)
  return files.flatMap(([path, change], index) => {
    if (!isObject(change)) return []
    const input = {
      file_path: path,
      ...(typeof change.content === "string"
        ? {
            old_string: change.type === "delete" ? change.content : "",
            new_string: change.type === "add" ? change.content : "",
          }
        : {}),
    }
    const output = [change.move_path, change.unified_diff, item.stdout, item.stderr].filter(Boolean).join("\n")
    return pair(files.length === 1 ? id : `${id}:${index}`, "Edit", input, output)
  })
}
