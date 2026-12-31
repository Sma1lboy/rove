import { randomUUID } from "node:crypto"
import { StringDecoder } from "node:string_decoder"
import type { AutomationEnvPolicy } from "../automations/automation-env.ts"
import type { DaemonFrame, PtySessionExit } from "../contracts/protocol.ts"
import {
  DEFAULT_TERMINAL_COLORS,
  type TerminalDefaultColors,
  parseTerminalDefaultColors,
} from "../tasks/terminal-colors.ts"
import { type TerminalModeTrack, freshModeTrack } from "../tasks/terminal-modes.ts"
import { KittyTransmits } from "./kitty-transmits.ts"
import type { PtyChild, PtyDriver } from "./pty-driver.ts"
import type { PtyFreezeSink } from "./pty-freeze-store.ts"
import type { PtyCloseReason, PtySessionEndInfo } from "./pty-observability.ts"

export const LAUNCH_PREFIX_FILE = ".rove-launch.json"

export interface PtySpawnSpec {
  readonly cwd: string
  readonly command?: readonly string[]
  readonly shell?: string
  readonly cols?: number
  readonly rows?: number
  readonly defaultColors?: TerminalDefaultColors
  readonly envPolicy?: AutomationEnvPolicy
}

export interface PtyAttachResult {
  readonly replay: string
  readonly alive: boolean
  readonly pid: number | null
  readonly created: boolean
  readonly respawned: boolean
  readonly offset: number
  readonly sinceValid: boolean
  readonly cols: number
  readonly rows: number
}

export type PtySink = (frame: DaemonFrame) => void

export interface PtySessionState {
  key: string
  generation: string
  readonly cwd: string
  proc: PtyChild | null
  alive: boolean
  chunks: Buffer[]
  bytes: number
  totalBytes: number
  lastActiveAt: number
  inputAt?: number
  handAt?: number
  cols: number
  rows: number
  command: readonly string[]
  envPolicy?: AutomationEnvPolicy
  launchFile?: string
  title: string
  programStatusEvent?: import("../activity/program-status-event").ProgramStatusEvent
  oscSignals?: import("./osc-signals").OscSignals
  titleCarry: string
  readonly titleDecoder: StringDecoder
  colorQueryCarry: string
  defaultColors: TerminalDefaultColors
  modes: TerminalModeTrack
  ringModes: TerminalModeTrack
  readonly kitty: KittyTransmits
  ringImageBytes?: number
  imageBytes?: import("../infra/image-bytes.ts").ImageBytes
  readonly emulatorSinks: Set<object>
  readonly sinks: Map<object, PtySink>
  parked: boolean
  parkedScreenBytes: number
  launchedAt?: number
  exit: PtySessionExit | null
  closedByRequest?: boolean
  closeReason?: PtyCloseReason
  interruptedAt?: number
  restored: boolean
  evicted?: boolean
  handedOff?: boolean
  lastFreezeAtMs: number
  frozenTotalBytes?: number
}

export type { PtyFreezeSink }

export interface PtyHostOptions {
  readonly onProgramStatus?: (event: import("../activity/program-status-event").ProgramStatusEvent) => void
  readonly onSessionClosed?: (key: string) => void
  readonly onSessionStart?: () => void
  readonly onSessionSpawned?: (key: string) => void
  readonly onSessionEnd?: () => void
  readonly onSessionExit?: (info: PtySessionEndInfo) => void
  readonly freeze?: PtyFreezeSink
  readonly scrollbackCap?: number
  readonly driver?: PtyDriver
  readonly log?: (event: string, message: string) => void
}

export function freshSessionState(key: string, spec: PtySpawnSpec, argv: readonly string[]): PtySessionState {
  return {
    key,
    generation: randomUUID(),
    cwd: spec.cwd,
    proc: null,
    alive: true,
    chunks: [],
    bytes: 0,
    totalBytes: 0,
    lastActiveAt: Date.now(),
    cols: spec.cols ?? 80,
    rows: spec.rows ?? 24,
    command: argv,
    ...(spec.envPolicy ? { envPolicy: spec.envPolicy } : {}),
    title: "",
    titleCarry: "",
    titleDecoder: new StringDecoder("utf8"),
    colorQueryCarry: "",
    defaultColors: parseTerminalDefaultColors(spec.defaultColors) ?? DEFAULT_TERMINAL_COLORS,
    modes: freshModeTrack(),
    ringModes: freshModeTrack(),
    kitty: new KittyTransmits(),
    sinks: new Map(),
    emulatorSinks: new Set(),
    parked: false,
    parkedScreenBytes: 0,
    exit: null,
    restored: false,
    lastFreezeAtMs: 0,
    frozenTotalBytes: 0,
  }
}
