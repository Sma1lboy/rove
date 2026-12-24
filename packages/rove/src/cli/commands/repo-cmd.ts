import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { hasHelpFlag, matchFlagValue } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export const REPO_USAGE = [
  `Usage: ${CLI_NAME} repo <show|set|unset> [path] [options]`,
  "",
  "Manage a repo's per-user init override (state.json fallback for repos",
  "that don't ship .rove/init.sh / .rove/init-prompt.md).",
  "",
  "Commands:",
  "  show [path]                 Print the override + repo convention files",
  "  set [path] <options>        Set the init script and/or first prompt",
  "  unset [path] [--init-script] [--init-prompt]   Clear one or both (default: both)",
  "",
  "Set options (later wins; *-file reads from disk):",
  "  --init-script <text>        Inline shell to run before the engine",
  "  --init-script-file <path>   Read the init script from a file",
  "  --init-prompt <text>        Inline first prompt for the engine",
  "  --init-prompt-file <path>   Read the first prompt from a file",
  "",
  "  path defaults to the current directory (resolved to its git toplevel).",
  "",
].join("\n")

function usageError(message: string): never {
  process.stderr.write(`${CLI_NAME} repo: ${message}\n\n${REPO_USAGE}\n`)
  process.exit(2)
}

function readArgFile(path: string): string {
  try {
    return readFileSync(resolve(process.cwd(), expandTilde(path)), "utf8")
  } catch (err) {
    usageError(`cannot read ${path}: ${errorMessage(err)}`)
  }
}

interface RepoFlags {
  path?: string
  initScript?: string
  initPrompt?: string
}

function parseRepoArgs(args: readonly string[]): RepoFlags {
  const out: RepoFlags = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    const scriptMatch = matchFlagValue(args, i, ["--init-script"])
    if (scriptMatch.matched) {
      if (scriptMatch.value === undefined) usageError("--init-script requires a value")
      out.initScript = scriptMatch.value
      i = scriptMatch.nextIndex
      continue
    }
    const scriptFileMatch = matchFlagValue(args, i, ["--init-script-file"])
    if (scriptFileMatch.matched) {
      if (scriptFileMatch.value === undefined) usageError("--init-script-file requires a value")
      out.initScript = readArgFile(scriptFileMatch.value)
      i = scriptFileMatch.nextIndex
      continue
    }
    const promptMatch = matchFlagValue(args, i, ["--init-prompt"])
    if (promptMatch.matched) {
      if (promptMatch.value === undefined) usageError("--init-prompt requires a value")
      out.initPrompt = promptMatch.value
      i = promptMatch.nextIndex
      continue
    }
    const promptFileMatch = matchFlagValue(args, i, ["--init-prompt-file"])
    if (promptFileMatch.matched) {
      if (promptFileMatch.value === undefined) usageError("--init-prompt-file requires a value")
      out.initPrompt = readArgFile(promptFileMatch.value)
      i = promptFileMatch.nextIndex
      continue
    }
    if (a.startsWith("-")) usageError(`unknown flag "${a}"`)
    else if (out.path === undefined) out.path = a
    else usageError(`unexpected argument "${a}"`)
  }
  return out
}

function parseUnsetArgs(args: readonly string[]): { path?: string; clearScript: boolean; clearPrompt: boolean } {
  let path: string | undefined
  let clearScript = false
  let clearPrompt = false
  for (const a of args) {
    if (a === "--init-script") clearScript = true
    else if (a === "--init-prompt") clearPrompt = true
    else if (a.startsWith("-")) usageError(`unknown flag "${a}"`)
    else if (path === undefined) path = a
    else usageError(`unexpected argument "${a}"`)
  }
  if (!clearScript && !clearPrompt) {
    clearScript = true
    clearPrompt = true
  }
  return { path, clearScript, clearPrompt }
}

export async function runRepoSubcommand(args: readonly string[]): Promise<void> {
  const [verb, ...rest] = args
  if (verb === undefined || verb === "--help" || verb === "-h" || verb === "help") {
    process.stdout.write(`${REPO_USAGE}\n`)
    return
  }

  if (!SUBCOMMAND_VERBS.repo.includes(verb)) usageError(`unknown verb "${verb}"`)
  if (hasHelpFlag(rest)) {
    process.stdout.write(`${REPO_USAGE}\n`)
    return
  }

  const { getRepoInitOverride, setRepoInitOverride, resolveRepoRoot } = await import(
    "@sma1lboy/rove-core/state/repos/repos.ts"
  )

  if (verb === "show") {
    let pathArg: string | undefined
    for (const a of rest) {
      if (a.startsWith("-")) usageError(`unknown flag "${a}"`)
      else if (pathArg === undefined) pathArg = a
      else usageError(`unexpected argument "${a}"`)
    }
    const repo = resolveRepoRoot(resolve(process.cwd(), expandTilde(pathArg ?? ".")))
    const override = getRepoInitOverride(repo)
    const { describeRepoInitSources } = await import("@sma1lboy/rove-core/state/repos/repo-init.ts")
    const sources = describeRepoInitSources(repo)
    console.log(`repo: ${repo}`)
    for (const group of [sources.script, sources.prompt]) {
      group.forEach((source, index) => {
        console.log(`  ${`${source.rel}:`.padEnd(22)}${describeSource(group, index)}`)
      })
    }
    const { readBranchPrefix } = await import("@sma1lboy/rove-core/orchestrator/branch-prefix.ts")
    const prefix = readBranchPrefix(repo)
    console.log(`  ${".rove/branch-prefix:".padEnd(22)}${prefix ? `"${prefix}"` : "(none)"}`)
    console.log(`  override initScript:  ${override.initScript ? quotePreview(override.initScript) : "(unset)"}`)
    console.log(`  override initPrompt:  ${override.initPrompt ? quotePreview(override.initPrompt) : "(unset)"}`)
    return
  }

  if (verb === "set") {
    const flags = parseRepoArgs(rest)
    if (flags.initScript === undefined && flags.initPrompt === undefined) {
      usageError("set needs at least one of --init-script(-file) / --init-prompt(-file)")
    }
    const repo = resolveRepoRoot(resolve(process.cwd(), expandTilde(flags.path ?? ".")))
    const next = setRepoInitOverride(repo, {
      ...(flags.initScript !== undefined ? { initScript: flags.initScript } : {}),
      ...(flags.initPrompt !== undefined ? { initPrompt: flags.initPrompt } : {}),
    })
    console.log(`updated override for ${repo}`)
    console.log(`  initScript: ${next.initScript ? quotePreview(next.initScript) : "(unset)"}`)
    console.log(`  initPrompt: ${next.initPrompt ? quotePreview(next.initPrompt) : "(unset)"}`)
    return
  }

  if (verb === "unset") {
    const { path, clearScript, clearPrompt } = parseUnsetArgs(rest)
    const repo = resolveRepoRoot(resolve(process.cwd(), expandTilde(path ?? ".")))
    const next = setRepoInitOverride(repo, {
      ...(clearScript ? { initScript: "" } : {}),
      ...(clearPrompt ? { initPrompt: "" } : {}),
    })
    console.log(`cleared override for ${repo}`)
    console.log(`  initScript: ${next.initScript ? quotePreview(next.initScript) : "(unset)"}`)
    console.log(`  initPrompt: ${next.initPrompt ? quotePreview(next.initPrompt) : "(unset)"}`)
    return
  }

  usageError(`unknown verb "${verb}"`)
}

function describeSource(group: readonly { present: boolean; effective: boolean }[], index: number): string {
  const source = group[index]
  if (!source) return "absent"
  if (source.effective) return "present (wins)"
  if (!source.present) return "absent"
  const shadowed = group.slice(0, index).some((earlier) => earlier.effective)
  return shadowed ? "present (shadowed)" : "present but empty (ignored)"
}

function quotePreview(value: string): string {
  const oneLine = value.replace(/\s+/g, " ").trim()
  return oneLine.length > 60 ? `"${oneLine.slice(0, 57)}…"` : `"${oneLine}"`
}
