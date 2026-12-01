import { embeddedTerminalEnv } from "@sma1lboy/rove-daemon/daemon/pty-env"

export function ptyEnv(base = process.env) {
  const { NO_COLOR: _noColor, ...env } = embeddedTerminalEnv(base)
  env.CLICOLOR = env.CLICOLOR ?? "1"
  env.COLORTERM = env.COLORTERM || "truecolor"
  return env
}
