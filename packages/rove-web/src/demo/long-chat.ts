import type { RawMessage, ReadReply, TranscriptUpdateEvent } from "../transcript/transcript-data.ts"
import { demoReplyDiagrams } from "./demo-diagrams.ts"
import { demoReplyImages, demoUserImages } from "./demo-images.ts"
import { demoReplyMath } from "./demo-math.ts"
import { demoReplyMedia } from "./demo-media.ts"

const query = new URLSearchParams(globalThis.location?.search ?? "")
const asked = Number(query.get("long"))
const quiet = Math.min(Number(query.get("quiet")) || 0, 400)
export const LONG_CHAT = {
  taskId: "B-MOMO",
  turns: asked > 0 ? Math.min(asked, 400) : 30,
  tools: 10,
  page: 50,
} as const

const START = Date.UTC(2026, 0, 5, 9)
const messages: RawMessage[] = []
const add = (role: string, blocks: RawMessage["blocks"], scheduled?: true) =>
  messages.push({
    role,
    blocks,
    index: messages.length,
    timestamp: new Date(START + messages.length * 40_000).toISOString(),
    ...(scheduled && { scheduled }),
  })

export function quietStart(n: number): void {
  add("assistant", [{ type: "thinking", text: `Look over the sessions (${n}).` }], true)
  add("assistant", [{ type: "tool_call", callId: `quiet-${n}`, name: "Bash", input: { command: "rove api context" } }])
  add("user", [{ type: "tool_result", callId: `quiet-${n}`, output: "3 sessions, none stuck" }])
}
export const quietEnd = (): number => add("assistant", [{ type: "text", text: "[quiet]" }])

for (let turn = 1; turn <= LONG_CHAT.turns; turn++) {
  if (turn === Math.ceil(LONG_CHAT.turns / 2) + 1)
    for (let n = 1; n <= quiet; n++) {
      quietStart(n)
      quietEnd()
    }
  add("user", [
    {
      type: "text",
      text: `Turn ${turn}: check the sample data of module ${turn}.${demoUserImages(turn, LONG_CHAT.turns)}`,
    },
  ])
  for (let step = 1; step <= LONG_CHAT.tools; step++) {
    const callId = `long-${turn}-${step}`
    add("assistant", [
      { type: "tool_call", callId, name: "Read", input: { file_path: `/demo/module-${turn}/step-${step}.txt` } },
    ])
    add("user", [{ type: "tool_result", callId, output: `module ${turn}, step ${step}: sample output` }])
  }
  add("assistant", [
    {
      type: "text",
      text: `Turn ${turn} done: module ${turn} has ${LONG_CHAT.tools} steps and nothing looks off.${demoReplyImages(turn, LONG_CHAT.turns)}${demoReplyDiagrams(turn, LONG_CHAT.turns) + demoReplyMath(turn, LONG_CHAT.turns)}${demoReplyMedia(turn, LONG_CHAT.turns)}`,
    },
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
  return longChatAdd(() => add(role, [{ type: "text", text }]), tab)
}

export function longChatAdd(write: () => void, tab = "tab-1"): TranscriptUpdateEvent {
  const firstIndex = messages.length
  write()
  return {
    taskId: LONG_CHAT.taskId,
    tab,
    source: "history",
    history: { messages: messages.slice(firstIndex), firstIndex },
    cursor: `new:${messages.length}`,
  }
}
