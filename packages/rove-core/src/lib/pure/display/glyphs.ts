import { DEFAULT_SPINNER_FRAMES } from "../../../engine/screen/spinner-frames"
import type { GlyphSetName } from "../../../state/prefs/glyph-set"
import { TERMINAL_CLOUD_DOT_ROWS, brailleOf } from "./cloud-dots"

export interface GlyphSet {
  readonly spinner: readonly string[]
  readonly idle: string
  readonly unseen: string
  readonly needsInput: string
  readonly attention: string
  readonly running: string
  readonly done: string
  readonly rateLimited: string
  readonly dead: string
  readonly routineFailed: string
  readonly subagent: string
  readonly remote: string
}

const CLOUD = brailleOf(TERMINAL_CLOUD_DOT_ROWS)

export const GLYPH_SETS: Readonly<Record<GlyphSetName, GlyphSet>> = {
  braille: {
    spinner: DEFAULT_SPINNER_FRAMES,
    idle: "○",
    unseen: "●",
    needsInput: "?",
    attention: "!",
    running: "●",
    done: "✓",
    rateLimited: "◷",
    dead: "†",
    routineFailed: "↻",
    subagent: "◇",
    remote: CLOUD,
  },
  starburst: {
    spinner: ["✻", "✼", "❉", "❊", "✺", "✹", "✸", "✶"],
    idle: "✧",
    unseen: "✦",
    needsInput: "?",
    attention: "❢",
    running: "✻",
    done: "✔",
    rateLimited: "◷",
    dead: "✞",
    routineFailed: "↻",
    subagent: "❖",
    remote: CLOUD,
  },
  ascii: {
    spinner: ["|", "/", "-", "\\"],
    idle: "o",
    unseen: "*",
    needsInput: "?",
    attention: "!",
    running: "*",
    done: "+",
    rateLimited: "~",
    dead: "x",
    routineFailed: "@",
    subagent: "&",
    remote: "@",
  },
}

export const DEFAULT_GLYPHS: GlyphSet = GLYPH_SETS.braille
