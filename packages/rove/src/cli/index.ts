#!/usr/bin/env bun
import { resolve } from "node:path"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { hasHelpFlag, matchFlagValue, switchFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { rejectionReason } from "@sma1lboy/rove-core/state/repos/project-eligibility.ts"
import { BUILTIN_VENDORS, type VendorId, coerceVendorId, isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import type { AdoptableWorktree } from "@sma1lboy/rove-core/types/worktree.ts"
import { matchPathGlob } from "../lib/path-glob.ts"
import { isPathLikeArg } from "./commands/open-dir-cmd.ts"
import { type CommandHandler, DYNAMIC_COMMANDS } from "./index-commands.ts"
import type { openLocalOrchestrator } from "./runtime/orchestrator-bridge.ts"
import { topLevelUsage } from "./usage.ts"

const bridge = () => import("./runtime/orchestrator-bridge.ts")

const CLI_NAME = ROVE_PRODUCT_NAME

const ADD_USAGE = [
  `Usage: ${CLI_NAME} add [path]`,
  `       ${CLI_NAME} add --remote --host <host> --user <user> --path <basePath> [--port N] [--key [path] | --password]`,
  "",
  "Save a repo for the new-task picker. With --remote, register an SSH-backed",
  "project whose worktrees live on <host>; engine launch over SSH is pending.",
  "",
].join("\n")

async function runAddSubcommand(rest: readonly string[]): Promise<void> {
  const remoteFlag = switchFlag(rest, "--remote")
  if (remoteFlag === undefined) {
    process.stderr.write(`${CLI_NAME} add: --remote takes true or false\n\n${ADD_USAGE}`)
    process.exit(2)
  }
  if (remoteFlag) {
    const { runAddRemote } = await import("./machine/add-remote.ts")
    await runAddRemote(rest.filter((a) => a !== "--remote" && !a.startsWith("--remote=")))
    return
  }
  const nonRemote = rest.filter((a) => a !== "--remote" && !a.startsWith("--remote="))
  const arg = nonRemote[0]
  if (arg === "help" || hasHelpFlag(nonRemote)) {
    process.stdout.write(ADD_USAGE)
    return
  }
  if (arg?.startsWith("-")) {
    process.stderr.write(`${CLI_NAME} add: unknown flag "${arg}"\n\n${ADD_USAGE}`)
    process.exit(2)
  }
  if (nonRemote.length > 1) {
    process.stderr.write(`${CLI_NAME} add: unexpected argument "${nonRemote[1]}"\n\n${ADD_USAGE}`)
    process.exit(2)
  }
  const target = resolve(process.cwd(), expandTilde(arg && arg.length > 0 ? arg : "."))
  const { addSavedRepo } = await import("@sma1lboy/rove-core/state/repos/repos.ts")
  const result = addSavedRepo(target)
  if (result.rejected) {
    process.stderr.write(
      `${CLI_NAME} add: "${arg && arg.length > 0 ? arg : "."}" cannot be a project — ${rejectionReason(result.rejected)} (resolved to ${result.path}).\n`,
    )
    process.exit(1)
  }
  if (result.added) {
    console.log(`added ${result.path} (${result.total} saved repo${result.total === 1 ? "" : "s"} total)`)
  } else {
    console.log(`already saved: ${result.path}`)
  }
  await adoptAllWorktrees(result.path)
}

const PURGE_FLAG = "--purge-credentials"

const REMOVE_USAGE = [
  `Usage: ${CLI_NAME} remove [path] [--purge-credentials]`,
  "",
  "Forget a saved project (drop it from the new-task picker). Non-destructive:",
  "the repo's files, worktrees, branches and tasks all stay on disk. A remote",
  "(ssh://) project also has its stored connection config dropped.",
  "",
  "  path defaults to the current directory. Pass an exact saved entry (e.g. a",
  "  remote `ssh://user@host` key) to remove it verbatim. Run with no match to",
  "  print the current saved projects.",
  "",
  "  --purge-credentials  also delete the remote project's SSH password from",
  "                       the OS keychain. Off by default: forgetting a project",
  "                       should not silently destroy a stored secret.",
  "",
].join("\n")

async function runRemoveSubcommand(rest: readonly string[]): Promise<void> {
  if (rest[0] === "help" || hasHelpFlag(rest)) {
    process.stdout.write(REMOVE_USAGE)
    return
  }
  const purgeCredentials = switchFlag(rest, PURGE_FLAG)
  const positional = rest.filter((a) => a !== PURGE_FLAG && !a.startsWith(`${PURGE_FLAG}=`))
  const arg = positional[0]
  if (purgeCredentials === undefined) {
    process.stderr.write(`${CLI_NAME} remove: ${PURGE_FLAG} takes true or false\n\n${REMOVE_USAGE}`)
    process.exit(2)
  }
  if (arg?.startsWith("-")) {
    process.stderr.write(`${CLI_NAME} remove: unknown flag "${arg}"\n\n${REMOVE_USAGE}`)
    process.exit(2)
  }
  if (positional.length > 1) {
    process.stderr.write(`${CLI_NAME} remove: unexpected argument "${positional[1]}"\n\n${REMOVE_USAGE}`)
    process.exit(2)
  }
  const { getRemoteRepoConfig, getSavedRepos, resolveRepoRoot } = await import(
    "@sma1lboy/rove-core/state/repos/repos.ts"
  )
  const saved = getSavedRepos()
  if (saved.length === 0) {
    console.log("no saved projects to remove.")
    return
  }
  const raw = arg && arg.length > 0 ? arg : "."
  const target = saved.includes(raw)
    ? raw
    : (() => {
        const abs = resolve(process.cwd(), expandTilde(raw))
        const top = resolveRepoRoot(abs)
        if (saved.includes(top)) return top
        if (saved.includes(abs)) return abs
        return null
      })()
  if (target === null) {
    process.stderr.write(`${CLI_NAME} remove: "${raw}" is not a saved project.\n\nSaved projects:\n`)
    for (const p of saved) process.stderr.write(`  ${p}\n`)
    process.exit(1)
  }
  const auth = getRemoteRepoConfig(target)?.auth
  const keychainRef = auth?.kind === "password" ? auth.keychainRef : null
  await (await bridge()).withDaemonOrLocal({
    daemon: (client) => client.request("project.forget", { repo: target }),
    local: (orch) => orch.forgetProject(target),
  })
  const remaining = getSavedRepos().length
  console.log(`removed ${target} (${remaining} saved repo${remaining === 1 ? "" : "s"} left)`)
  if (keychainRef) await reportCredentialExit(keychainRef, purgeCredentials)
}

async function reportCredentialExit(
  ref: { readonly service: string; readonly account: string },
  purge: boolean,
): Promise<void> {
  const { deleteKeychainPassword, isKeychainSupported } = await import("@sma1lboy/rove-core/exec/keychain.ts")
  if (!purge) {
    console.log(`note: its SSH password is still in the OS keychain (${ref.service}/${ref.account}).`)
    console.log(`      re-run with ${PURGE_FLAG} to delete it.`)
    return
  }
  if (!isKeychainSupported()) {
    console.error("--purge-credentials: the OS keychain is only wired for macOS; nothing deleted.")
    return
  }
  if (deleteKeychainPassword(ref)) console.log(`purged the keychain password (${ref.service}/${ref.account})`)
  else console.error(`--purge-credentials: no keychain item found for ${ref.service}/${ref.account}`)
}

async function adoptAllWorktrees(repo: string): Promise<void> {
  const orch = await (await bridge()).openLocalOrchestrator()
  let candidates: readonly AdoptableWorktree[]
  try {
    candidates = await orch.discoverAdoptableWorktrees(repo)
  } catch (err) {
    console.error(
      `(skipped worktree scan: ${errorMessage(err)}). Run git worktree list in the repository, then retry ${CLI_NAME} add.`,
    )
    return
  }
  if (candidates.length === 0) return
  console.log(`scanning ${repo}: ${candidates.length} unlinked worktree(s) → importing`)
  await adoptWorktreesInto(orch, repo, candidates, coerceVendorId(undefined))
}

async function adoptWorktreesInto(
  orch: Awaited<ReturnType<typeof openLocalOrchestrator>>,
  repo: string,
  list: readonly AdoptableWorktree[],
  vendor: VendorId,
): Promise<void> {
  for (const w of list) {
    const adopted = await (await bridge()).withDaemonOrLocal({
      daemon: async (client) =>
        (
          await client.request<{ task: { id: string; title: string } }>("worktree.adopt", {
            repo,
            worktreePath: w.path,
            branch: w.branch,
            vendor,
          })
        ).task,
      local: async () => orch.adoptWorktree({ repo, worktreePath: w.path, branch: w.branch, vendor }),
    })
    console.log(`  adopted ${w.branch} → task ${adopted.id} (${adopted.title})`)
  }
}

const ADOPT_USAGE = [
  `Usage: ${CLI_NAME} adopt [glob] [--repo <path>] [--vendor <v>] [--yes]`,
  "",
  `Import existing git worktrees in a repo as ${CLI_NAME} tasks.`,
  "No glob → dry-run listing. With a glob → list matches; --yes adopts them.",
  "",
  "Options:",
  "  --repo <path>   Repo to scan (default: current directory)",
  "  --vendor <v>    Engine vendor for adopted tasks",
  "  -y, --yes       Actually adopt the matched worktrees",
  "  -h, --help      Print this help",
  "",
].join("\n")

function adoptUsageError(message: string): never {
  process.stderr.write(`${CLI_NAME} adopt: ${message}\n\n${ADOPT_USAGE}\n`)
  process.exit(2)
}

async function runAdoptSubcommand(args: readonly string[]): Promise<void> {
  let glob: string | undefined
  let repoArg: string | undefined
  let vendorArg: string | undefined
  let yes = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === "--help" || a === "-h" || a === "help") {
      process.stdout.write(`${ADOPT_USAGE}\n`)
      return
    }
    const repoMatch = matchFlagValue(args, i, ["--repo"])
    if (repoMatch.matched) {
      if (repoMatch.value === undefined) adoptUsageError("--repo requires a value")
      repoArg = repoMatch.value
      i = repoMatch.nextIndex
      continue
    }
    const vendorMatch = matchFlagValue(args, i, ["--vendor"])
    if (vendorMatch.matched) {
      if (vendorMatch.value === undefined) adoptUsageError("--vendor requires a value")
      vendorArg = vendorMatch.value
      i = vendorMatch.nextIndex
      continue
    }
    if (a === "--yes" || a === "-y") {
      yes = true
    } else if (a && !a.startsWith("-") && glob === undefined) {
      glob = a
    } else {
      adoptUsageError(`unexpected argument "${a}"`)
    }
  }

  const { getCustomEngineIds, resolveRepoRoot } = await import("@sma1lboy/rove-core/state/repos/repos.ts")
  const repo = resolveRepoRoot(resolve(process.cwd(), expandTilde(repoArg && repoArg.length > 0 ? repoArg : ".")))

  const typed = vendorArg?.trim()
  if (typed && !isBuiltinVendor(typed) && !getCustomEngineIds().includes(typed)) {
    const known = [...BUILTIN_VENDORS, ...getCustomEngineIds()].join(", ")
    adoptUsageError(`unknown engine "${typed}" — no task was created. Known engines: ${known}`)
  }
  const vendor = coerceVendorId(vendorArg)

  const orch = await (await bridge()).openLocalOrchestrator()
  const worktrees = await orch.discoverAdoptableWorktrees(repo)
  if (worktrees.length === 0) {
    console.log(`no adoptable worktrees for ${repo} — every git worktree here is already a task`)
    return
  }

  const isMatch = (w: AdoptableWorktree) => !glob || matchPathGlob(glob, w.path)

  console.log(`adoptable worktrees in ${repo}:`)
  for (const w of worktrees) {
    const hit = glob ? (isMatch(w) ? "*" : " ") : "-"
    const dirtyTag = w.dirty === true ? "dirty" : w.dirty === null ? "dirty?" : ""
    const tags = [dirtyTag, w.roveManaged ? "" : "external"].filter(Boolean).join(",")
    console.log(`  ${hit} ${w.branch}\t${w.path}${tags ? `  (${tags})` : ""}`)
  }

  if (!glob) {
    console.log(`\npass a path glob to adopt, e.g.  ${CLI_NAME} adopt '${repo}/*' --yes`)
    return
  }
  const matched = worktrees.filter(isMatch)
  if (matched.length === 0) {
    console.log(`\nno worktrees match glob ${JSON.stringify(glob)}`)
    return
  }
  if (!yes) {
    console.log(`\n${matched.length} worktree(s) match — re-run with --yes to adopt them`)
    return
  }
  await adoptWorktreesInto(orch, repo, matched, vendor)
  console.log(`done — adopted ${matched.length} worktree(s)`)
}

function printTopLevelUsage(out: Pick<typeof process.stderr, "write">): void {
  out.write(`${topLevelUsage()}\n`)
}

const COMMANDS = new Map<string, CommandHandler>([
  ["add", runAddSubcommand],
  ["remove", runRemoveSubcommand],
  ["adopt", runAdoptSubcommand],
  ...DYNAMIC_COMMANDS,
])

async function main(): Promise<void> {
  const [, , ...rawArgs] = process.argv
  const [subcommand, ...rest] = rawArgs

  if (subcommand === "--version" || subcommand === "-v" || subcommand === "version") {
    const { CURRENT_VERSION } = await import("@sma1lboy/rove-core/version.ts")
    console.log(`${CLI_NAME} ${CURRENT_VERSION}`)
    return
  }
  if (subcommand === "--help" || subcommand === "-h" || subcommand === "help") {
    printTopLevelUsage(process.stdout)
    return
  }
  if (subcommand === "--skill") {
    const { runSkillSubcommand } = await import("./commands/skill-cmd.ts")
    await runSkillSubcommand(["print"])
    return
  }
  if (subcommand === "--web") {
    const { runWebSubcommand } = await import("./web-cmd.ts")
    await runWebSubcommand(rest)
    return
  }

  const handler = subcommand !== undefined ? COMMANDS.get(subcommand) : undefined
  if (handler) {
    await handler(rest)
    return
  }

  if (subcommand !== undefined && isPathLikeArg(subcommand)) {
    if (hasHelpFlag(rest)) {
      printTopLevelUsage(process.stdout)
      return
    }
    if (rest.length > 0) {
      console.error(`${CLI_NAME}: unexpected argument "${rest[0]}" after "${subcommand}"`)
      printTopLevelUsage(process.stderr)
      process.exit(2)
    }
    const { runOpenDirectory } = await import("./commands/open-dir-cmd.ts")
    await runOpenDirectory(subcommand)
    return
  }
  if (subcommand !== undefined) {
    console.error(`${CLI_NAME}: unknown command '${subcommand}'`)
    printTopLevelUsage(process.stderr)
    process.exit(2)
  }

  const { publishRoveTerminalTitle } = await import("../tui/lib/outer-terminal-title.ts")
  publishRoveTerminalTitle()

  const { launchTui } = await import("./onboarding/launch-tui.ts")
  await launchTui()
}

export const cliDone = main().catch(async (err) => {
  const { formatCliFailure } = await import("./runtime/cli-failure.ts")
  console.error(formatCliFailure(err, { cliName: CLI_NAME, argv: process.argv, cwd: process.cwd(), env: process.env }))
  process.exit(1)
})
