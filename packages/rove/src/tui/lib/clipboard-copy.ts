import { spawn } from "node:child_process"
import { clipboardBinaryOnPath, resolveClipboardCopyCommand } from "../../lib/clipboard-command"

export type Osc52Writer = (text: string) => boolean | undefined

let resolvedCommand: readonly string[] | null | undefined

function clipboardCommand(): readonly string[] | null {
  if (resolvedCommand === undefined) {
    resolvedCommand = resolveClipboardCopyCommand(process.platform, clipboardBinaryOnPath)
  }
  return resolvedCommand
}

export function pipeToClipboardCommand(text: string, cmd: readonly string[] | null): Promise<boolean> {
  if (!cmd || cmd.length === 0) return Promise.resolve(false)
  return new Promise((resolve) => {
    try {
      const proc = spawn(cmd[0] as string, cmd.slice(1), { stdio: ["pipe", "ignore", "ignore"] })
      let settled = false
      const done = (ok: boolean): void => {
        if (settled) return
        settled = true
        resolve(ok)
      }
      proc.on("error", () => done(false))
      proc.stdin.on("error", () => done(false))
      proc.on("close", (code) => done(code === 0))
      proc.stdin.end(text)
    } catch {
      resolve(false)
    }
  })
}

export async function copyTextToSystemClipboard(text: string, osc52: Osc52Writer): Promise<boolean> {
  const piped = await pipeToClipboardCommand(text, clipboardCommand())
  let escaped = false
  try {
    escaped = osc52(text) === true
  } catch {}
  return piped || escaped
}
