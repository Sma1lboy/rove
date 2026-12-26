import { randomBytes } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { basename, dirname, extname, isAbsolute, join } from "node:path"
import { promptAttachmentsDir } from "../../env.ts"
import { PDF_EXTENSION_REGEX, attachmentLabel } from "../pure/attachment-placeholders.ts"

export { attachmentLabel }

const ATTACHMENT_EXTENSION_REGEX = /\.(png|jpe?g|gif|webp|pdf)$/i

function removeOuterQuotes(text: string): string {
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return text.slice(1, -1)
  }
  return text
}

function stripBackslashEscapes(path: string): string {
  const salt = randomBytes(8).toString("hex")
  const placeholder = `__DOUBLE_BACKSLASH_${salt}__`
  return path.replace(/\\\\/g, placeholder).replace(/\\(.)/g, "$1").replaceAll(placeholder, "\\")
}

export function asAttachmentPath(text: string, exists: (p: string) => boolean = existsSync): string | null {
  const cleaned = stripBackslashEscapes(removeOuterQuotes(text.trim()))
  if (!ATTACHMENT_EXTENSION_REGEX.test(cleaned)) return null
  if (!isAbsolute(cleaned)) return null
  return exists(cleaned) ? cleaned : null
}

export function asAttachmentPaths(pasted: string, exists: (p: string) => boolean = existsSync): string[] | null {
  const lines = pasted
    .split(/\r\n?|\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  if (lines.length === 0) return null
  const paths: string[] = []
  for (const line of lines) {
    const p = asAttachmentPath(line, exists)
    if (!p) return null
    paths.push(p)
  }
  return paths
}

export function appendAttachmentRefs(prompt: string, attachments: readonly string[]): string {
  if (attachments.length === 0) return prompt
  const refs = attachments.map((p, i) => `${attachmentLabel(p, i)}: ${p}`).join("\n")
  return `${prompt}\n\n${refs}`
}

async function capture(cmd: string[]): Promise<string | null> {
  try {
    const proc = Bun.spawn(cmd, { stdin: "ignore", stdout: "pipe", stderr: "ignore" })
    const out = await new Response(proc.stdout).text()
    return (await proc.exited) === 0 ? out : null
  } catch {
    return null
  }
}

export async function captureClipboardAttachment(): Promise<string | null> {
  if (process.platform === "darwin") {
    const furl = await capture(["osascript", "-e", "get POSIX path of (the clipboard as «class furl»)"])
    const fromFile = furl ? asAttachmentPath(furl) : null
    if (fromFile) return fromFile

    const dest = newAttachmentPath()
    const saved = await capture([
      "osascript",
      "-e",
      "set png_data to (the clipboard as «class PNGf»)",
      "-e",
      `set fp to open for access POSIX file "${dest}" with write permission`,
      "-e",
      "write png_data to fp",
      "-e",
      "close access fp",
    ])
    return saved !== null && existsSync(dest) ? dest : null
  }

  if (process.platform === "linux") {
    for (const cmd of [
      ["wl-paste", "--type", "image/png"],
      ["xclip", "-selection", "clipboard", "-t", "image/png", "-o"],
    ]) {
      try {
        const proc = Bun.spawn(cmd, { stdin: "ignore", stdout: "pipe", stderr: "ignore" })
        const bytes = new Uint8Array(await new Response(proc.stdout).arrayBuffer())
        if ((await proc.exited) === 0 && bytes.length > 0) {
          const dest = newAttachmentPath()
          writeFileSync(dest, bytes)
          return dest
        }
      } catch {}
    }
    return null
  }

  return null
}

export function stagePromptImage(path: string): string {
  if (
    dirname(path) === promptAttachmentsDir() ||
    !ATTACHMENT_EXTENSION_REGEX.test(path) ||
    PDF_EXTENSION_REGEX.test(path)
  )
    return path
  try {
    const dest = newAttachmentPath(extname(path))
    copyFileSync(path, dest)
    return dest
  } catch {
    return path
  }
}

function newAttachmentPath(extension = ".png"): string {
  const dir = promptAttachmentsDir()
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "")
  return join(dir, `paste-${stamp}-${randomBytes(4).toString("hex")}${extension}`)
}

const SPILLED_PROMPT_MAX_BYTES = 1024 * 1024
const SPILLED_PROMPT_HEAD = "The message is too long to paste into the input box. Its full text is saved at:\n"
const SPILLED_PROMPT_TAIL = "\n\nRead that file in full; it is the message for this turn."

export function spillPromptText(text: string): string {
  const path = newAttachmentPath(".md")
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, text, { mode: 0o600 })
  return `${SPILLED_PROMPT_HEAD}${path}${SPILLED_PROMPT_TAIL}`
}

export function spilledPromptPath(text: string): string | null {
  if (!text.startsWith(SPILLED_PROMPT_HEAD) || !text.endsWith(SPILLED_PROMPT_TAIL)) return null
  const end = text.length - SPILLED_PROMPT_TAIL.length
  if (end <= SPILLED_PROMPT_HEAD.length) return null
  const path = text.slice(SPILLED_PROMPT_HEAD.length, end)
  if (path.includes("\n") || path.includes("\0")) return null
  if (dirname(path) !== promptAttachmentsDir() || !/^paste-[^/\\]+\.md$/u.test(basename(path))) return null
  return path
}

export function expandSpilledPrompt(text: string): string {
  const path = spilledPromptPath(text)
  if (!path) return text
  try {
    const info = statSync(path)
    if (!info.isFile() || info.size > SPILLED_PROMPT_MAX_BYTES) return text
    return readFileSync(path, "utf8")
  } catch {
    return text
  }
}
