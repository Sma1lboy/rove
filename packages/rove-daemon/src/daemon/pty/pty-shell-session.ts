import { rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { isPosixShell } from "../infra/platform-shell.js"

export const SHELL_SESSION_MARK = ": rove-shell-session\n"
export const SHELL_SESSION_CLEAR = "\x1b[H\x1b[2J\x1b[3J"

export function afterLaunch(data: Buffer, end: number, launchedAt: number, launching: boolean, since = 0): Buffer {
  const start = end - data.length
  const at = data.lastIndexOf(SHELL_SESSION_CLEAR)
  const engineAt = at >= 0 && start + at >= launchedAt ? start + at + SHELL_SESSION_CLEAR.length : undefined
  const shown = engineAt ?? (launching && start <= launchedAt ? end : start)
  return data.subarray(Math.min(Math.max(shown, since), end) - start)
}

export interface ShellSession {
  readonly argv: readonly string[]
  readonly file: string
  readonly input: string
}

function quote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

export function shellSession(
  command: readonly string[],
  id: string,
  platform: NodeJS.Platform = process.platform,
  dir: string = tmpdir(),
): ShellSession | null {
  const [shell, flag, script] = command
  if (platform === "win32" || command.length !== 3 || flag !== "-ilc") return null
  if (!shell || !script?.startsWith(SHELL_SESSION_MARK) || !isPosixShell(shell)) return null
  const file = path.join(dir, `rove-launch-${id}.sh`)
  const body = [
    "__rove_shell_session=1",
    `printf '${SHELL_SESSION_CLEAR.replaceAll("\x1b", "\\033")}'`,
    script,
    "unset __rove_shell_session",
    `rm -f ${quote(file)}`,
    "",
  ].join("\n")
  writeFileSync(file, body, { mode: 0o600, flag: "wx" })
  return { argv: [shell, "-il"], file, input: ` . ${quote(file)}\r` }
}

export function dropShellSessionFile(file: string | undefined): void {
  if (file) rmSync(file, { force: true })
}
