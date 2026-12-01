import { spawnSync } from "node:child_process"

export type ClipboardProbe = (binary: string) => boolean

const CLIPBOARD_CANDIDATES: Readonly<Record<string, readonly (readonly string[])[]>> = {
  darwin: [["pbcopy"]],
  linux: [["wl-copy"], ["xclip", "-selection", "clipboard", "-in"], ["xsel", "--clipboard", "--input"]],
  win32: [["clip"], ["powershell", "-NoProfile", "-Command", "Set-Clipboard"]],
}

export function resolveClipboardCopyCommand(
  platform: NodeJS.Platform | string,
  hasCommand: ClipboardProbe,
): readonly string[] | null {
  for (const candidate of CLIPBOARD_CANDIDATES[platform] ?? []) {
    if (hasCommand(candidate[0] as string)) return candidate
  }
  return null
}

export const clipboardBinaryOnPath: ClipboardProbe = (binary) => {
  try {
    const command = process.platform === "win32" ? "where" : "which"
    return spawnSync(command, [binary], { encoding: "utf8" }).status === 0
  } catch {
    return false
  }
}
