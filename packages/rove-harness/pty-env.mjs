import { embeddedTerminalEnv } from "@sma1lboy/rove-daemon/daemon/pty/pty-env.js"

export function ptyEnv(base = process.env) {
  const env = embeddedTerminalEnv(base)
  env.CLICOLOR = env.CLICOLOR ?? "1"
  env.COLORTERM = env.COLORTERM || "truecolor"
  return env
}
