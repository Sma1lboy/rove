import { resolveSessionShell } from "../infra/platform-shell.js"
import { parseTerminalDefaultColors } from "../tasks/terminal-colors.ts"
import type { PtySessionState, PtySpawnSpec } from "./pty-host-types.ts"

export interface WarmSpareDeps {
  readonly spawn: (key: string, spec: PtySpawnSpec, spare: boolean) => PtySessionState
  readonly endChild: (session: PtySessionState) => Promise<void>
  readonly markExited: (session: PtySessionState) => void
  readonly log?: (event: string, message: string) => void
  readonly onSessionStart?: () => void
}

export class WarmSpare {
  private spare: PtySessionState | null = null

  constructor(private readonly deps: WarmSpareDeps) {}

  warm(cwd: string, shell?: string, cols = 80, rows = 24): void {
    const argv0 = shell ?? resolveSessionShell()
    if (this.spare?.alive && this.spare.cwd === cwd && this.spare.command[0] === argv0) return
    const old = this.spare
    this.spare = null
    if (old) void this.deps.endChild(old)
    const session = this.deps.spawn("::spare", { cwd, command: [argv0], cols, rows }, true)
    this.spare = session.alive ? session : null
  }

  adopt(key: string, spec: PtySpawnSpec): PtySessionState | null {
    if (spec.envPolicy) return null
    const spare = this.spare
    if (!spare?.alive || spare.cwd !== spec.cwd) return null
    const want = spec.command && spec.command.length > 0 ? spec.command : [spec.shell ?? resolveSessionShell()]
    if (want.length !== 1 || want[0] !== spare.command[0]) return null
    this.spare = null
    spare.key = key
    spare.defaultColors = parseTerminalDefaultColors(spec.defaultColors) ?? spare.defaultColors
    const cols = spec.cols ?? spare.cols
    const rows = spec.rows ?? spare.rows
    if (spare.cols !== cols || spare.rows !== rows) {
      spare.cols = cols
      spare.rows = rows
      try {
        spare.proc?.resize(cols, rows)
      } catch {
        this.deps.markExited(spare)
        return null
      }
    }
    this.deps.log?.("pty", `adopted warm shell for ${key} (pid ${spare.proc?.pid})`)
    this.deps.onSessionStart?.()
    this.warm(spec.cwd, spare.command[0], cols, rows)
    return spare
  }

  async end(): Promise<void> {
    const spare = this.spare
    this.spare = null
    if (spare) await this.deps.endChild(spare)
  }
}
