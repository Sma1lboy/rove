import { stripVTControlCharacters } from "node:util"

const URL = "https://rove.run/install.sh"
const FAILED = "Could not download the Rove installer, so nothing was installed. Check your connection, then try again."

export function installCommand(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): { readonly run: string; readonly shown: string } {
  const own = env.ROVE_DESKTOP_INSTALL_CMD?.trim() || (platform === "win32" && "npm install -g bun @sma1lboy/rove")
  if (own) return { run: own, shown: own }
  return {
    run: `script=$(curl -fsSL ${URL}) && [ -n "$script" ] || { echo '${FAILED}' >&2; exit 1; }; printf '%s\\n' "$script" | sh`,
    shown: `curl -fsSL ${URL} | sh`,
  }
}

export interface InstallWords {
  readonly offline: string
  readonly stopped: (exit: string) => string
}

const ENGLISH: InstallWords = { offline: FAILED, stopped: (exit) => `The installer stopped with an error${exit}.` }

export function installLog(command: string, words: InstallWords = ENGLISH) {
  let text = ""
  const output = () => stripVTControlCharacters(text.replace(/\r$/, ""))
  const log = (body: string) => `$ ${command}\n${body}`
  return {
    append(chunk: string) {
      text = (text + chunk).replace(/\r\n/g, "\n").replace(/^[^\n]*\r(?=[^\r\n])/gm, "")
      return log(output())
    },
    failure(code: number | null) {
      const lines = output().split("\n")
      const index = lines.findLastIndex((line) => line === FAILED || /^error:\s*\S/i.test(line))
      const reason = index < 0 ? null : lines.splice(index, 1)[0]?.replace(/^error:\s*/i, "")
      const exit = code === null ? "" : ` (exit ${code})`
      return { status: reason === FAILED ? words.offline : (reason ?? words.stopped(exit)), log: log(lines.join("\n")) }
    },
  }
}
