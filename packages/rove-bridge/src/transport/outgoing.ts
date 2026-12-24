import { responseError } from "./protocol.ts"

const MB = 1024 * 1024

export const OWNER_ANSWERS_MAX = 96 * MB
export const ROOM_ANSWERS_MAX = 32 * MB
export const PROXY_WAITING_MAX = 16 * MB
const ALL_ANSWERS_MAX = 256 * MB
const SMALL_SPARE = 16 * MB
const BIG_ANSWER = MB

export const waitingMax = (answersMax: number): number => answersMax + SMALL_SPARE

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

function refusal(ws: AnswerLine, frame: string, answersMax: number): readonly [code: string, message: string] | null {
  const bytes = frame.length * 3 < BIG_ANSWER ? 0 : Buffer.byteLength(frame)
  if (bytes < BIG_ANSWER) return null
  if (bytes > answersMax) return ["ANSWER_TOO_LARGE", "this is too large to send here"]
  if (ws.getBufferedAmount() + bytes > answersMax || waitingInAll() + bytes > ALL_ANSWERS_MAX)
    return ["ANSWER_WAITS", "too much is still on its way to you: try again in a moment"]
  behind.add(ws)
  return null
}

export function sendAnswer(ws: AnswerLine, id: number, frame: string, answersMax: number, compress?: boolean): void {
  const refused = refusal(ws, frame, answersMax)
  sendOrEnd(ws, refused ? responseError(id, ...refused) : frame, compress)
}
