import { hasHelpOutsideValues, parseBoolLiteral } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { builtinModMissingMessage } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { takeMachineFlag } from "./api/runtime/forward-cli.ts"
import { booleanFlagsOf, knownFlagsOf, repeatableFlagsOf } from "./api/runtime/invoke-core.ts"
import { parseFlags } from "./api/verbs/flags.ts"
import { GROUP_MOD, type ParsedArgs, type VerbSpec, verbInstalled } from "./api/verbs/types.ts"
import { loadVerb } from "./api/verbs/verb-loader.ts"

export function splitLeadingGlobalFlags(argv: readonly string[]): {
  verbName: string | undefined
  args: string[]
} {
  const leading: string[] = []
  let i = 0
  while (i < argv.length) {
    const arg = argv[i]
    if (arg === undefined) break
    if (arg === "--pretty" || arg === "--envelope") {
      leading.push(arg)
      const next = argv[i + 1]
      if (next !== undefined && parseBoolLiteral(next) !== undefined) {
        leading.push(next)
        i += 2
      } else {
        i += 1
      }
      continue
    }
    if (arg.startsWith("--pretty=") || arg.startsWith("--envelope=") || arg.startsWith("--machine=")) {
      leading.push(arg)
      i += 1
      continue
    }
    if (arg === "--machine") {
      leading.push(arg)
      if (argv[i + 1] !== undefined) {
        leading.push(argv[i + 1] as string)
        i += 2
      } else {
        i += 1
      }
      continue
    }
    break
  }
  const verbName = argv[i]
  return { verbName, args: [...leading, ...argv.slice(i + 1)] }
}

export async function parseVerbFlags(verb: VerbSpec, rest: readonly string[]): Promise<ParsedArgs> {
  const argv =
    verb.name === "web" ? (await import("./api/handlers/session/handlers-web.ts")).normalizeWebArgv(rest) : rest
  return parseFlags(argv, booleanFlagsOf(verb), repeatableFlagsOf(verb), knownFlagsOf(verb))
}

async function asksForHelp(verb: VerbSpec, args: readonly string[]): Promise<boolean> {
  try {
    return (await parseVerbFlags(verb, takeMachineFlag(args).rest)).help
  } catch {
    return hasHelpOutsideValues(args)
  }
}

export async function apiHelp(argv: readonly string[]): Promise<string | null> {
  const { verbName, args } = splitLeadingGlobalFlags(argv)
  if (verbName === "--help" || verbName === "-h" || verbName === "help") {
    return (await import("./api/verbs/schema.ts")).apiUsage()
  }
  if (!verbName || !args.some((arg) => arg === "-h" || arg.startsWith("--help"))) return null
  const verb = await loadVerb(verbName)
  if (!verb || !(await asksForHelp(verb, args))) return null
  const help = (await import("./api/verbs/schema.ts")).verbHelp(verb)
  const mod = GROUP_MOD[verb.group]
  return mod === undefined || verbInstalled(verb)
    ? help
    : `${help}\n\nNot available yet: ${builtinModMissingMessage(mod)}.`
}
