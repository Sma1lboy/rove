import type { RawMessage, ReadReply, TranscriptUpdateEvent } from "../transcript/transcript-data.ts"

const asked = Number(new URLSearchParams(globalThis.location?.search ?? "").get("long"))
export const LONG_CHAT = {
  taskId: "B-MOMO",
  turns: asked > 0 ? Math.min(asked, 400) : 30,
  tools: 10,
  page: 50,
} as const

const START = Date.UTC(2026, 0, 5, 9)
const messages: RawMessage[] = []
const add = (role: string, blocks: RawMessage["blocks"]) =>
  messages.push({
    role,
    blocks,
    index: messages.length,
    timestamp: new Date(START + messages.length * 40_000).toISOString(),
  })
for (let turn = 1; turn <= LONG_CHAT.turns; turn++) {
  add("user", [{ type: "text", text: `Turn ${turn}: check the sample data of module ${turn}.` }])
  for (let step = 1; step <= LONG_CHAT.tools; step++) {
    const callId = `long-${turn}-${step}`
    add("assistant", [
      { type: "tool_call", callId, name: "Read", input: { file_path: `/demo/module-${turn}/step-${step}.txt` } },
    ])
    add("user", [{ type: "tool_result", callId, output: `module ${turn}, step ${step}: sample output` }])
  }
  add("assistant", [
    { type: "text", text: `Turn ${turn} done: module ${turn} has ${LONG_CHAT.tools} steps and nothing looks off.` },
  ])
}

export function longChatRead(cursor: unknown): ReadReply {
  const [side, at] = typeof cursor === "string" ? cursor.split(":") : []
  const edge = Number(at)
  const start = side === "new" ? edge : Math.max(0, (side === "old" ? edge : messages.length) - LONG_CHAT.page)
  const end =
    side === "new" ? Math.min(messages.length, edge + LONG_CHAT.page) : side === "old" ? edge : messages.length
  return {
    source: "history",
    history: { messages: messages.slice(start, end), firstIndex: start },
    cursor: `new:${end}`,
    olderCursor: start > 0 ? `old:${start}` : null,
  }
}

export function longChatSay(role: string, text: string, tab = "tab-1"): TranscriptUpdateEvent {
  add(role, [{ type: "text", text }])
  const firstIndex = messages.length - 1
  return {
    taskId: LONG_CHAT.taskId,
    tab,
    source: "history",
    history: { messages: messages.slice(firstIndex), firstIndex },
    cursor: `new:${messages.length}`,
  }
}
