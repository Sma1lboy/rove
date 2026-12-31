import type { ScreenRow } from "../../types/screen-chat.ts"
import { RULE, grey, inked, textOf } from "../adapters/claude-code-local/screen-chat-menu.ts"

interface EngineBox {
  readonly mark: string
  readonly ruled: boolean
  readonly locked?: { readonly says: string; readonly keys: RegExp }
}

const BOXES: Readonly<Record<string, EngineBox>> = {
  claude: { mark: "❯", ruled: true },
  antigravity: { mark: ">", ruled: true },
  codex: {
    mark: "›",
    ruled: false,
    locked: { says: "This conversation is open in another app", keys: /^\s*r retry\s+f fork\b/ },
  },
}
const MAX_ROWS = 12
const OPTION = /^\s*[❯›>] (\d+\. .+)/
const CURSOR = /^\s*[❯›>] /
const FOOTER_ROWS = 3
const LOCK_ROWS = 6
const FOOTER =
  /\bpaste code here if prompted\b|\benter\s+to\b|\besc\s+to\s+(?:cancel|go\s+back|exit|close|dismiss|skip)\b/i

const SIGN_IN = /\b(?:sign|log)(?:ging|ing)?[ -]?in\b|\bpaste code\b|\bapi key\b|\btrust th/i

export const hasEngineInput = (protocol: string | undefined): boolean => protocol !== undefined && protocol in BOXES

const hasInk = (row: ScreenRow, mark: string): boolean =>
  !inked(row)
    .filter((run) => run.text.trim() !== mark)
    .every(grey)

export type EngineWaits = { readonly for: "input" | "shell" } | { readonly for: "menu"; readonly option?: string }

export function engineWaits(
  protocol: string | undefined,
  screen: readonly ScreenRow[],
  opts: { readonly starting?: boolean } = {},
): EngineWaits | null {
  const box = protocol ? BOXES[protocol] : undefined
  if (!box) return null
  const lines = screen.map((row) => textOf(row).trimEnd())
  const { locked } = box
  if (locked) {
    const last = lines.filter((line) => line.trim()).slice(-LOCK_ROWS)
    if (locked.keys.test(last.at(-1) ?? "") && last.some((line) => line.includes(locked.says)))
      return { for: "menu", option: locked.says }
  }
  const starts = (line: string | undefined) => line === box.mark || line?.startsWith(`${box.mark} `) === true
  const rules = lines.flatMap((line, i) => (RULE.test(line) ? [i] : []))
  const found = box.ruled ? (rules.at(-2) ?? -2) + 1 : lines.map(starts).lastIndexOf(true)
  const at = found >= 0 && starts(lines[found]) ? found : -1
  if (box.ruled && /^!(\s|$)/.test(lines[found] ?? "")) return { for: "shell" }
  const draftEnd = lines.indexOf("", Math.max(at, 0))
  const drafted = at >= 0 && !box.ruled && !OPTION.test(lines[at] ?? "")
  const tail = drafted ? lines.slice(draftEnd < 0 ? lines.length : draftEnd) : lines
  const under = drafted || (at < 0 && !opts.starting) ? tail.filter(Boolean).slice(-FOOTER_ROWS) : lines.slice(at + 1)
  const footer = FOOTER.test(under.join("\n"))
  const below = lines.slice(Math.max(at, 0))
  const picked =
    below.filter((line) => OPTION.test(line)).at(-1) ??
    (footer
      ? below
          .slice(0, below.map((line) => FOOTER.test(line)).lastIndexOf(true))
          .filter((line) => CURSOR.test(line))
          .at(-1)
      : undefined)
  const covered = OPTION.test(lines[at] ?? "") || lines.slice(rules.at(-1)).some((line) => CURSOR.test(line))
  if (at >= 0 && !(footer && (covered || !box.ruled))) {
    const inHistory = !tail.some(Boolean) || tail.some((line) => line.startsWith("• "))
    return opts.starting && drafted && inHistory ? null : { for: "input" }
  }
  const signIn = at < 0 && opts.starting && SIGN_IN.test(lines.join("\n"))
  if (!picked && !footer && !signIn) return null
  const option = picked?.replace(/^\s*[❯›>] (?:✔ |\d+\. )?/, "").trim()
  return { for: "menu", ...(option ? { option } : {}) }
}

export function engineInputTyped(protocol: string | undefined, screen: readonly ScreenRow[]): boolean {
  const box = protocol ? BOXES[protocol] : undefined
  if (!box) return false
  const lines = screen.map((row) => textOf(row).trimEnd())
  const starts = (line: string | undefined) => line === box.mark || line?.startsWith(`${box.mark} `) === true
  const rules = lines.flatMap((line, i) => (RULE.test(line) ? [i] : []))
  const at = box.ruled ? (rules.at(-2) ?? -2) + 1 : lines.map(starts).lastIndexOf(true)
  if (at < 0 || !starts(lines[at])) return false
  const blank = lines.indexOf("", at)
  const end = box.ruled ? (rules.at(-1) as number) : blank < 0 ? lines.length : blank
  return screen.slice(at, end).some((row) => hasInk(row, box.mark))
}

export function engineInputRows(protocol: string | undefined, screen: readonly ScreenRow[]): number {
  const box = protocol ? BOXES[protocol] : undefined
  if (!box) return 0
  const lines = screen.map((row) => textOf(row).trimEnd())
  if (lines.at(-1) === "") return 0
  const rules = lines.flatMap((line, i) => (RULE.test(line) ? [i] : []))
  const at = box.ruled
    ? rules.length >= 2 && rules.at(-1) === (rules.at(-2) as number) + 2
      ? (rules.at(-2) as number) + 1
      : -1
    : lines.map((line) => line === box.mark || line.startsWith(`${box.mark} `)).lastIndexOf(true)
  if (at < 0 || !lines[at]?.startsWith(box.mark)) return 0
  if (hasInk(screen[at] as ScreenRow, box.mark)) return 0
  const top = box.ruled || lines[at - 1] === "" ? at - 1 : at
  const count = lines.length - top
  return top > 0 && count <= MAX_ROWS ? count : 0
}
