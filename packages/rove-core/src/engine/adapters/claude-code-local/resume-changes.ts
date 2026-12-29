import { readFile } from "node:fs/promises"
import { argvHasFlag, flagValue } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"

const SETS_SESSION = /<command-name>\/(?:model|effort|fast|add-dir|cd)<\/command-name>/
const MODE_ON_SCREEN: Readonly<Record<string, RegExp>> = {
  bypassPermissions: /\bbypass permissions on\b/,
  acceptEdits: /\baccept edits on\b/,
  plan: /\bplan mode on\b/,
  auto: /\bauto mode on\b/,
  default: /\bmanual mode on\b/,
}
const ALIAS = /^(?:opus|sonnet|haiku|fable)$/

const bare = (model: string): string => model.replace(/\[.*\]$/, "").replace(/^.*\//, "")

export function sameClaudeModel(pinned: string, used: string): boolean {
  const [want, got] = [bare(pinned), bare(used)]
  if (ALIAS.test(want)) return got.split("-").includes(want)
  return got === want || (got.startsWith(`${want}-`) && /^\d{8}$/.test(got.slice(want.length + 1)))
}

function startMode(argv: readonly string[], first: string | undefined): string | undefined {
  return argvHasFlag(argv, "--dangerously-skip-permissions")
    ? "bypassPermissions"
    : (flagValue(argv, "--permission-mode") ?? first)
}

export async function claudeResumeChanges(session: {
  readonly transcriptPath: string
  readonly argv: readonly string[]
  readonly screen: string
}): Promise<string | null> {
  let model: string | undefined
  let firstMode: string | undefined
  for (const line of (await readFile(session.transcriptPath, "utf8")).split("\n")) {
    const answers = line.includes('"assistant"')
    const commands = line.includes("<command-name>/")
    const mode = firstMode === undefined && line.includes('"permission-mode"')
    if (!answers && !commands && !mode) continue
    let record: Record<string, unknown>
    try {
      record = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    if (record.isSidechain === true) continue
    if (mode && record.type === "permission-mode" && typeof record.permissionMode === "string")
      firstMode = record.permissionMode
    const message = isObject(record.message) ? record.message : {}
    if (record.type === "user" && typeof message.content === "string" && SETS_SESSION.test(message.content))
      return "with a model, effort or folder set inside the session"
    if (record.type === "assistant" && typeof message.model === "string" && message.model !== "<synthetic>")
      model = message.model
  }
  const pinned = flagValue(session.argv, "--model")
  if (!pinned) return "without a model of its own"
  if (!model || !sameClaudeModel(pinned, model)) return "on another model than it was started with"
  const shown = MODE_ON_SCREEN[startMode(session.argv, firstMode) ?? ""]
  return shown?.test(session.screen) ? null : "in another permission mode than it was started with"
}
