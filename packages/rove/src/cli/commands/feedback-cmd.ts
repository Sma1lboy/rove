import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  FEEDBACK_KINDS,
  type FeedbackKind,
  isFeedbackKind,
  submitFeedback,
} from "@sma1lboy/rove-core/lib/node/feedback.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { matchFlagValue } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export const FEEDBACK_USAGE = [
  `Usage: ${CLI_NAME} feedback --title <text> (--body <text> | --body-file <path>) [--kind bug|idea|question]`,
  "",
  "File a GitHub issue on the Rove repository using the GitHub CLI. Rove appends its",
  "version, OS, install kind and default engine to the body.",
  "",
  "Requires:",
  "  gh auth login",
  "Without a signed-in gh, prints a prefilled new-issue link to open instead.",
  "",
  "Options:",
  "  --title <text>       Issue title",
  "  --body <text>        Issue body",
  "  --body-file <path>   Read the issue body from a file; use - for stdin",
  "  --kind <kind>        bug (default, label bug), idea (enhancement) or question",
  "  -h, --help           Print this help",
  "",
].join("\n")

type ParsedFeedbackArgs = {
  help: boolean
  title?: string
  body?: string
  bodyFile?: string
  kind?: string
}

function usageError(message: string): never {
  process.stderr.write(`${CLI_NAME} feedback: ${message}\n\n${FEEDBACK_USAGE}\n`)
  process.exit(2)
}

function readBodyFile(path: string): string {
  try {
    if (path === "-") return readFileSync(0, "utf8")
    return readFileSync(resolve(process.cwd(), expandTilde(path)), "utf8")
  } catch (err) {
    process.stderr.write(`${CLI_NAME} feedback: cannot read ${path}: ${errorMessage(err)}\n`)
    process.exit(1)
  }
}

export function parseFeedbackArgs(args: readonly string[]): ParsedFeedbackArgs {
  const parsed: ParsedFeedbackArgs = { help: false }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === "--help" || arg === "-h" || arg === "help") return { ...parsed, help: true }
    const titleMatch = matchFlagValue(args, i, ["--title"])
    if (titleMatch.matched) {
      if (titleMatch.value === undefined) usageError("--title requires a value")
      parsed.title = titleMatch.value
      i = titleMatch.nextIndex
      continue
    }
    const bodyMatch = matchFlagValue(args, i, ["--body"])
    if (bodyMatch.matched) {
      if (bodyMatch.value === undefined) usageError("--body requires a value")
      parsed.body = bodyMatch.value
      i = bodyMatch.nextIndex
      continue
    }
    const bodyFileMatch = matchFlagValue(args, i, ["--body-file"])
    if (bodyFileMatch.matched) {
      if (bodyFileMatch.value === undefined) usageError("--body-file requires a value")
      parsed.bodyFile = bodyFileMatch.value
      i = bodyFileMatch.nextIndex
      continue
    }
    const kindMatch = matchFlagValue(args, i, ["--kind"])
    if (kindMatch.matched) {
      if (kindMatch.value === undefined) usageError("--kind requires a value")
      if (!isFeedbackKind(kindMatch.value)) usageError(`--kind must be one of ${FEEDBACK_KINDS.join(", ")}`)
      parsed.kind = kindMatch.value
      i = kindMatch.nextIndex
      continue
    }
    usageError(`unexpected argument "${arg}"`)
  }
  return parsed
}

export async function runFeedbackSubcommand(args: readonly string[]): Promise<void> {
  const parsed = parseFeedbackArgs(args)
  if (parsed.help) {
    process.stdout.write(`${FEEDBACK_USAGE}\n`)
    return
  }
  if (!parsed.title) usageError("--title is required")
  if (parsed.body && parsed.bodyFile) usageError("pass either --body or --body-file, not both")

  const body = parsed.bodyFile ? readBodyFile(parsed.bodyFile) : parsed.body
  if (!body) usageError("--body or --body-file is required")

  const result = await submitFeedback({ title: parsed.title, body, kind: parsed.kind as FeedbackKind | undefined })
  if (result.filed) {
    console.log(`filed issue #${result.number}: ${result.url}`)
    return
  }
  console.log(`not filed: ${result.hint}\n${result.url}`)
}
