export type MouseProtocol = "none" | "x10" | "vt200" | "drag" | "any"
export type MouseEncoding = "default" | "sgr" | "sgr-pixels"

export interface TerminalModes {
  applicationCursorKeys: boolean
  applicationKeypad: boolean
  origin: boolean
  wraparound: boolean
  reverseWraparound: boolean
  cursorBlink: boolean
  cursorVisible: boolean
  insertMode: boolean
  sendFocus: boolean
  bracketedPaste: boolean
  synchronizedOutput: boolean
  altScreen: boolean
  graphemeCluster: boolean
  colorSchemeReport: boolean
  inBandResize: boolean
  mouseProtocol: MouseProtocol
  mouseEncoding: MouseEncoding
}

export type StringKind = "st" | "osc"

export interface TerminalModeTrack {
  modes: TerminalModes
  carry: string
  inString: StringKind | null
}

const DEFAULT_MODES: Readonly<TerminalModes> = {
  applicationCursorKeys: false,
  applicationKeypad: false,
  origin: false,
  wraparound: true,
  reverseWraparound: false,
  cursorBlink: false,
  cursorVisible: true,
  insertMode: false,
  sendFocus: false,
  bracketedPaste: false,
  synchronizedOutput: false,
  altScreen: false,
  graphemeCluster: true,
  colorSchemeReport: false,
  inBandResize: false,
  mouseProtocol: "none",
  mouseEncoding: "default",
}

const MOUSE_PROTOCOLS: Readonly<Record<number, MouseProtocol>> = { 9: "x10", 1000: "vt200", 1002: "drag", 1003: "any" }
const MOUSE_ENCODINGS: Readonly<Record<number, MouseEncoding>> = { 1006: "sgr", 1016: "sgr-pixels" }

const MAX_CARRY = 64

const MODE_FINALS = new Set([0x68, 0x6c, 0x70, 0x63])

const DA1_REPLY = "\x1b[?62;4;22;52c"

export function freshModeTrack(modes: TerminalModes = { ...DEFAULT_MODES }): TerminalModeTrack {
  return { modes, carry: "", inString: null }
}

export function normalizeTerminalModes(raw: unknown): TerminalModes {
  const modes = { ...DEFAULT_MODES }
  if (typeof raw !== "object" || raw === null) return modes
  const record = raw as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_MODES) as (keyof TerminalModes)[]) {
    if (typeof record[key] === "boolean" && typeof modes[key] === "boolean") (modes[key] as boolean) = record[key]
  }
  if (Object.values(MOUSE_PROTOCOLS).includes(record.mouseProtocol as MouseProtocol))
    modes.mouseProtocol = record.mouseProtocol as MouseProtocol
  if (Object.values(MOUSE_ENCODINGS).includes(record.mouseEncoding as MouseEncoding))
    modes.mouseEncoding = record.mouseEncoding as MouseEncoding
  return modes
}

export function scanTerminalModes(track: TerminalModeTrack, chunk: string): string[] {
  const text = track.carry + chunk
  track.carry = ""
  const replies: string[] = []
  let i = 0
  if (track.inString) {
    const end = stringEnd(text, 0, track.inString)
    if (end < 0) {
      if (text.endsWith("\x1b")) track.carry = "\x1b"
      return replies
    }
    track.inString = null
    i = end
  }
  i = text.indexOf("\x1b", i)
  while (i !== -1) {
    if (i + 1 >= text.length) {
      track.carry = "\x1b"
      break
    }
    const next = text.charCodeAt(i + 1)
    if (next === 0x5b) {
      const end = csiEnd(text, i + 2)
      if (end === -1) {
        if (text.length - i <= MAX_CARRY) track.carry = text.slice(i)
        break
      }
      if (end >= 0 && MODE_FINALS.has(text.charCodeAt(end)))
        applyCsi(track.modes, text.slice(i + 2, end), text[end] as string, replies)
      i = text.indexOf("\x1b", end >= 0 ? end + 1 : i + 2)
      continue
    }
    const kind = STRING_INTRODUCERS[text[i + 1] as string]
    if (kind) {
      const end = stringEnd(text, i + 2, kind)
      if (end < 0) {
        track.inString = kind
        if (text.endsWith("\x1b")) track.carry = "\x1b"
        break
      }
      if (text[i + 1] === "_" && text[i + 2] === "G" && text.endsWith("\x1b\\", end)) {
        const reply = kittyQueryReply(text.slice(i + 3, end - 2))
        if (reply) replies.push(reply)
      }
      i = text.indexOf("\x1b", end)
      continue
    }
    if (next === 0x3d) track.modes.applicationKeypad = true
    else if (next === 0x3e) track.modes.applicationKeypad = false
    else if (next === 0x63) track.modes = { ...DEFAULT_MODES }
    i = text.indexOf("\x1b", i + 1)
  }
  return replies
}

export function terminalModePreamble(modes: TerminalModes): string {
  const set: number[] = []
  const reset: number[] = []
  if (modes.applicationCursorKeys) set.push(1)
  if (modes.origin) set.push(6)
  if (!modes.wraparound) reset.push(7)
  if (modes.cursorBlink) set.push(12)
  if (!modes.cursorVisible) reset.push(25)
  if (modes.reverseWraparound) set.push(45)
  for (const [mode, protocol] of Object.entries(MOUSE_PROTOCOLS)) if (modes.mouseProtocol === protocol) set.push(+mode)
  for (const [mode, encoding] of Object.entries(MOUSE_ENCODINGS)) if (modes.mouseEncoding === encoding) set.push(+mode)
  if (modes.sendFocus) set.push(1004)
  if (modes.bracketedPaste) set.push(2004)
  if (!modes.graphemeCluster) reset.push(2027)
  if (modes.colorSchemeReport) set.push(2031)
  if (modes.inBandResize) set.push(2048)
  let out = modes.altScreen ? "\x1b[?1049h" : ""
  if (set.length > 0) out += `\x1b[?${set.join(";")}h`
  if (reset.length > 0) out += `\x1b[?${reset.join(";")}l`
  if (modes.applicationKeypad) out += "\x1b="
  if (modes.insertMode) out += "\x1b[4h"
  return out
}

export function replayStart(track: TerminalModeTrack, ring: Buffer): number {
  if (!track.inString) return 0
  const text = track.carry + ring.toString("latin1")
  const end = stringEnd(text, 0, track.inString)
  return end < 0 ? ring.byteLength : Math.max(0, end - track.carry.length)
}

const STRING_INTRODUCERS: Readonly<Record<string, StringKind>> = { _: "st", P: "st", "^": "st", X: "st", "]": "osc" }

export function kittyQueryReply(body: string): string | null {
  const semi = body.indexOf(";")
  const keys = new Map(
    (semi === -1 ? body : body.slice(0, semi)).split(",").map((pair) => pair.split("=", 2) as [string, string]),
  )
  const id = keys.get("i")
  if (keys.get("a") !== "q" || !id || keys.get("q") === "2") return null
  const medium = keys.get("t") ?? "d"
  const format = keys.get("f") ?? "32"
  const error =
    medium !== "d"
      ? "EBADF:only direct transmission is supported"
      : !["24", "32", "100"].includes(format)
        ? "EINVAL:unknown format"
        : null
  if (!error && keys.get("q") === "1") return null
  return `\x1b_Gi=${id};${error ?? "OK"}\x1b\\`
}

function stringEnd(text: string, from: number, kind: StringKind): number {
  const esc = text.indexOf("\x1b", from)
  const bel = kind === "osc" ? text.indexOf("\x07", from) : -1
  if (bel !== -1 && (esc === -1 || bel < esc)) return bel + 1
  if (esc === -1 || esc + 1 >= text.length) return -1
  return text[esc + 1] === "\\" ? esc + 2 : esc
}

function csiEnd(text: string, from: number): number {
  for (let j = from; j < text.length; j++) {
    const c = text.charCodeAt(j)
    if (c >= 0x40 && c <= 0x7e) return j
    if (c < 0x20 || c > 0x3f) return -2
  }
  return -1
}

function applyCsi(modes: TerminalModes, body: string, final: string, replies: string[]): void {
  let start = 0
  let prefix = ""
  const first = body.charCodeAt(0)
  if (first >= 0x3c && first <= 0x3f) {
    prefix = body[0] as string
    start = 1
  }
  let end = body.length
  while (end > start && body.charCodeAt(end - 1) <= 0x2f) end--
  const intermediates = body.slice(end)
  const params = body
    .slice(start, end)
    .split(";")
    .map((param) => Number.parseInt(param.split(":")[0] ?? "", 10) || 0)
  if (intermediates === "" && (final === "h" || final === "l")) {
    const on = final === "h"
    if (prefix === "?") for (const mode of params) setPrivateMode(modes, mode, on)
    else if (prefix === "" && params.includes(4)) modes.insertMode = on
  } else if (intermediates === "$" && final === "p" && (prefix === "?" || prefix === "")) {
    const mode = params[0] ?? 0
    const value = prefix === "?" ? privateModeValue(modes, mode) : ansiModeValue(modes, mode)
    replies.push(`\x1b[${prefix}${mode};${value}$y`)
  } else if (intermediates === "!" && final === "p" && prefix === "") {
    softReset(modes)
  } else if (intermediates === "" && final === "c" && prefix === "" && (params[0] ?? 0) === 0) {
    replies.push(DA1_REPLY)
  }
}

function setPrivateMode(modes: TerminalModes, mode: number, on: boolean): void {
  if (mode in MOUSE_PROTOCOLS) {
    modes.mouseProtocol = on ? (MOUSE_PROTOCOLS[mode] as MouseProtocol) : "none"
    return
  }
  if (mode in MOUSE_ENCODINGS) {
    modes.mouseEncoding = on ? (MOUSE_ENCODINGS[mode] as MouseEncoding) : "default"
    return
  }
  switch (mode) {
    case 1:
      modes.applicationCursorKeys = on
      break
    case 6:
      modes.origin = on
      break
    case 7:
      modes.wraparound = on
      break
    case 12:
      modes.cursorBlink = on
      break
    case 25:
      modes.cursorVisible = on
      break
    case 45:
      modes.reverseWraparound = on
      break
    case 66:
      modes.applicationKeypad = on
      break
    case 1004:
      modes.sendFocus = on
      break
    case 47:
    case 1047:
    case 1049:
      modes.altScreen = on
      break
    case 2004:
      modes.bracketedPaste = on
      break
    case 2026:
      modes.synchronizedOutput = on
      break
    case 2027:
      modes.graphemeCluster = on
      break
    case 2031:
      modes.colorSchemeReport = on
      break
    case 2048:
      modes.inBandResize = on
      break
  }
}

function softReset(modes: TerminalModes): void {
  Object.assign(modes, {
    applicationCursorKeys: false,
    applicationKeypad: false,
    origin: false,
    wraparound: true,
    reverseWraparound: false,
    cursorVisible: true,
    insertMode: false,
    sendFocus: false,
    bracketedPaste: false,
    synchronizedOutput: false,
  } satisfies Partial<TerminalModes>)
}

const NOT_RECOGNIZED = 0
const SET = 1
const RESET = 2
const PERMANENTLY_SET = 3
const PERMANENTLY_RESET = 4

const flag = (on: boolean): number => (on ? SET : RESET)

function privateModeValue(modes: TerminalModes, mode: number): number {
  if (mode in MOUSE_PROTOCOLS) return flag(modes.mouseProtocol === MOUSE_PROTOCOLS[mode])
  if (mode in MOUSE_ENCODINGS) return flag(modes.mouseEncoding === MOUSE_ENCODINGS[mode])
  switch (mode) {
    case 1:
      return flag(modes.applicationCursorKeys)
    case 6:
      return flag(modes.origin)
    case 7:
      return flag(modes.wraparound)
    case 8:
      return PERMANENTLY_SET
    case 12:
      return flag(modes.cursorBlink)
    case 25:
      return flag(modes.cursorVisible)
    case 45:
      return flag(modes.reverseWraparound)
    case 66:
      return flag(modes.applicationKeypad)
    case 67:
    case 1005:
    case 1015:
      return PERMANENTLY_RESET
    case 1004:
      return flag(modes.sendFocus)
    case 1048:
      return SET
    case 47:
    case 1047:
    case 1049:
      return flag(modes.altScreen)
    case 2004:
      return flag(modes.bracketedPaste)
    case 2026:
      return flag(modes.synchronizedOutput)
    case 2027:
      return flag(modes.graphemeCluster)
    case 2031:
      return flag(modes.colorSchemeReport)
    case 2048:
      return flag(modes.inBandResize)
    default:
      return NOT_RECOGNIZED
  }
}

function ansiModeValue(modes: TerminalModes, mode: number): number {
  switch (mode) {
    case 2:
      return PERMANENTLY_RESET
    case 4:
      return flag(modes.insertMode)
    case 12:
      return PERMANENTLY_SET
    case 20:
      return RESET
    default:
      return NOT_RECOGNIZED
  }
}
