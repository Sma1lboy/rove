import { mark, noted } from "./probe-zero.ts"
import { responseError } from "./protocol.ts"

const MB = 1024 * 1024

const ANSWERS_MAX = 96 * MB
export const OWNER_WAITING_MAX = ANSWERS_MAX + 16 * MB
export const PROXY_WAITING_MAX = 16 * MB
const ALL_ANSWERS_MAX = 256 * MB
const BIG_ANSWER = MB
const PIECE_CHARS = 16 * 1024
const WHOLE_CHARS = 4 * PIECE_CHARS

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

export function sendOrEnd(ws: Line, data: string | Uint8Array, compress?: boolean): boolean {
  if (noted(ws, data, () => ws.send(data, process.env.ROVE_SEND_ZIP === "1" || compress)) !== 0 || data.length === 0) return true
  mark(ws, `TERMINATE after 0 for ${String(data).slice(0, 80)}`)
  ws.terminate?.()
  return false
}

function refusal(ws: AnswerLine, bytes: number): readonly [code: string, message: string] | null {
  if (bytes > ANSWERS_MAX) return ["ANSWER_TOO_LARGE", "this is too large to send here"]
  if (ws.getBufferedAmount() + bytes > ANSWERS_MAX || waitingInAll() + bytes > ALL_ANSWERS_MAX)
    return ["ANSWER_WAITS", "too much is still on its way to you: try again in a moment"]
  return null
}

function sendPieces(ws: Line, id: number, frame: string, compress?: boolean): void {
  for (let at = 0; at < frame.length; ) {
    let end = Math.min(at + PIECE_CHARS, frame.length)
    if (end < frame.length && (frame.charCodeAt(end - 1) & 0xfc00) === 0xd800) end++
    if (!sendOrEnd(ws, `~${id} ${at} ${frame.length} ${frame.slice(at, end)}`, compress)) return
    at = end
  }
}

export function sendAnswer(ws: AnswerLine, id: number, frame: string, pieces: boolean, compress?: boolean): void {
  const bytes = frame.length * 3 < BIG_ANSWER ? 0 : Buffer.byteLength(frame)
  const refused = bytes < BIG_ANSWER ? null : refusal(ws, bytes)
  if (refused) sendOrEnd(ws, responseError(id, ...refused), compress)
  else if (pieces && frame.length > WHOLE_CHARS) sendPieces(ws, id, frame, compress)
  else sendOrEnd(ws, frame, compress)
  if (bytes >= BIG_ANSWER) behind.add(ws)
}
