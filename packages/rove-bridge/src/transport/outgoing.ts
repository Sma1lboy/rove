import { responseError } from "./protocol.ts"

const MB = 1024 * 1024

const ANSWERS_MAX = 96 * MB
export const OWNER_WAITING_MAX = ANSWERS_MAX + 16 * MB
export const PROXY_WAITING_MAX = 16 * MB
const ALL_ANSWERS_MAX = 256 * MB
const BIG_ANSWER = MB
const PIECE_CHARS = 16 * 1024
const WHOLE_CHARS = 4 * PIECE_CHARS
const ROOM_FIRST = 32 * PIECE_CHARS
const ROOM_LEAST = 8 * PIECE_CHARS
const ROOM_MOST = 8 * MB
const QUICK_MS = 1000
const SLOW_MS = 2000
const FILE_OPS = new Set(["files.text", "file.read", "file.part", "attachment.get"])

interface Line {
  send(data: string | Uint8Array, compress?: boolean): unknown
  terminate?(): void
}

interface AnswerLine extends Line {
  getBufferedAmount(): number
}

interface Rest {
  readonly id: number
  readonly frame: string
  readonly bytes: number
  at: number
}

interface Flow {
  readonly line: AnswerLine
  readonly compress?: boolean
  readonly waiting: Rest[]
  readonly marks: { readonly upTo: number; readonly at: number }[]
  sent: number
  arrived: number | null
  room: number
}

export interface AnswerHow {
  readonly pieces: boolean
  readonly acks?: boolean
  readonly yields?: boolean
  readonly compress?: boolean
}

const flows = new Map<AnswerLine, Flow>()

export const yieldsToOthers = (op: string, args: Readonly<Record<string, unknown>>): boolean =>
  FILE_OPS.has(op) || (op === "diff.file" && args.content === true)

function flowOf(line: AnswerLine, { acks, compress }: AnswerHow): Flow {
  const known = flows.get(line)
  const flow = known ?? { line, compress, waiting: [], marks: [], sent: 0, arrived: null, room: ROOM_FIRST }
  if (acks) flow.arrived ??= 0
  if (!known) flows.set(line, flow)
  return flow
}

export function forgetAnswers(line: AnswerLine): void {
  const flow = flows.get(line)
  if (flow) flow.waiting.length = 0
  flows.delete(line)
}

const waitingOn = ({ line, waiting }: Flow): number =>
  waiting.reduce((all, { bytes, frame, at }) => all + bytes * (1 - at / frame.length), line.getBufferedAmount())

function waitingInAll(): number {
  let all = 0
  for (const flow of flows.values()) all += waitingOn(flow)
  return all
}

export function sendOrEnd(ws: Line, data: string | Uint8Array, compress?: boolean): boolean {
  if (ws.send(data, compress) !== 0 || data.length === 0) return true
  ws.terminate?.()
  return false
}

function refusal(flow: Flow, bytes: number): readonly [code: string, message: string] | null {
  if (bytes > ANSWERS_MAX) return ["ANSWER_TOO_LARGE", "this is too large to send here"]
  if (waitingOn(flow) + bytes > ANSWERS_MAX || waitingInAll() + bytes > ALL_ANSWERS_MAX)
    return ["ANSWER_WAITS", "too much is still on its way to you: try again in a moment"]
  return null
}

function sendPiece(flow: Flow, rest: Rest): boolean {
  const { id, frame, at } = rest
  let end = Math.min(at + PIECE_CHARS, frame.length)
  if (end < frame.length && (frame.charCodeAt(end - 1) & 0xfc00) === 0xd800) end++
  if (!sendOrEnd(flow.line, `~${id} ${at} ${frame.length} ${frame.slice(at, end)}`, flow.compress)) {
    forgetAnswers(flow.line)
    return false
  }
  rest.at = end
  flow.sent += end - at
  if (flow.arrived !== null) flow.marks.push({ upTo: flow.sent, at: performance.now() })
  return true
}

const onItsWay = ({ line, sent, arrived }: Flow): number =>
  arrived === null ? line.getBufferedAmount() : sent - arrived

function sendWaiting(flow: Flow): void {
  while (onItsWay(flow) < flow.room) {
    const rest = flow.waiting.shift()
    if (!rest || !sendPiece(flow, rest)) return
    if (rest.at < rest.frame.length) flow.waiting.push(rest)
  }
}

export function lineHasRoom(line: AnswerLine): void {
  const flow = flows.get(line)
  if (flow) sendWaiting(flow)
}

export function piecesArrived(line: AnswerLine, upTo: number): void {
  const flow = flows.get(line)
  if (!flow || flow.arrived === null || !(upTo > flow.arrived && upTo <= flow.sent)) return
  const last = flow.marks.findIndex((mark) => mark.upTo >= upTo)
  const took = performance.now() - (flow.marks[last]?.at ?? 0)
  flow.marks.splice(0, last)
  if (took < QUICK_MS) flow.room = Math.min(ROOM_MOST, flow.room + upTo - flow.arrived)
  else if (took > SLOW_MS) flow.room = Math.max(ROOM_LEAST, flow.room / 2)
  flow.arrived = upTo
  sendWaiting(flow)
}

export function sendAnswer(line: AnswerLine, id: number, frame: string, how: AnswerHow): void {
  const inPieces = how.pieces && frame.length > WHOLE_CHARS
  const waits = inPieces && how.yields === true
  const bytes = !waits && frame.length * 3 < BIG_ANSWER ? 0 : Buffer.byteLength(frame)
  if (!inPieces && bytes < BIG_ANSWER) {
    sendOrEnd(line, frame, how.compress)
    return
  }
  const flow = flowOf(line, how)
  const refused = !waits && bytes < BIG_ANSWER ? null : refusal(flow, bytes)
  const whole = refused ? responseError(id, ...refused) : inPieces ? null : frame
  if (whole !== null) {
    if (!sendOrEnd(line, whole, how.compress)) forgetAnswers(line)
  } else {
    const rest = { id, frame, bytes: bytes || Buffer.byteLength(frame), at: 0 }
    if (waits) {
      flow.waiting.push(rest)
      sendWaiting(flow)
    } else while (rest.at < frame.length && sendPiece(flow, rest));
  }
}
