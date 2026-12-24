import { pushEvent, responseError } from "./protocol.ts"

const MB = 1024 * 1024

const ANSWERS_MAX = 96 * MB
export const OWNER_WAITING_MAX = ANSWERS_MAX + 16 * MB
export const PROXY_WAITING_MAX = 16 * MB
const ALL_ANSWERS_MAX = 256 * MB
const BIG_ANSWER = MB

interface Line {
  send(data: string | Uint8Array, compress?: boolean): unknown
  terminate?(): void
}

interface AnswerLine extends Line {
  getBufferedAmount(): number
}

const behind = new Set<AnswerLine>()

function waitingInAll(): number {
  let all = 0
  for (const ws of behind) {
    const waiting = ws.getBufferedAmount()
    if (waiting === 0) behind.delete(ws)
    all += waiting
  }
  return all
}

export function sendOrEnd(ws: Line, data: string | Uint8Array, compress?: boolean): void {
  if (ws.send(data, compress) === 0 && data.length > 0) ws.terminate?.()
}

function refusal(ws: AnswerLine, bytes: number): readonly [code: string, message: string] | null {
  if (bytes > ANSWERS_MAX) return ["ANSWER_TOO_LARGE", "this is too large to send here"]
  if (ws.getBufferedAmount() + bytes > ANSWERS_MAX || waitingInAll() + bytes > ALL_ANSWERS_MAX)
    return ["ANSWER_WAITS", "too much is still on its way to you: try again in a moment"]
  return null
}

export function sendAnswer(ws: AnswerLine, id: number, frame: string, compress?: boolean): void {
  const bytes = frame.length * 3 < BIG_ANSWER ? 0 : Buffer.byteLength(frame)
  const refused = bytes < BIG_ANSWER ? null : refusal(ws, bytes)
  if (!refused && bytes >= BIG_ANSWER) {
    behind.add(ws)
    sendOrEnd(ws, pushEvent("answer.coming", { id, bytes }), compress)
  }
  sendOrEnd(ws, refused ? responseError(id, ...refused) : frame, compress)
}
