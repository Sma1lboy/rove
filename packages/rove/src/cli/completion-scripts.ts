import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { SUBCOMMAND_VERBS, TOP_LEVEL_SUBCOMMANDS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import type { ProductCliName } from "@sma1lboy/rove-core/product.ts"

export const SHELLS = ["bash", "zsh", "fish"] as const

export type ShellKind = (typeof SHELLS)[number]

export type SubVerbs = ReadonlyArray<readonly [command: string, verbs: readonly string[]]>

export function isShellKind(value: string | undefined): value is ShellKind {
  return SHELLS.some((shell) => shell === value)
}

const SHIPPED_COMPLETIONS_DIR = fileURLToPath(new URL("../completions/", import.meta.url))

export function shippedCompletionsPath(
  shell: ShellKind,
  cliName: ProductCliName,
  dir: string = SHIPPED_COMPLETIONS_DIR,
): string {
  return join(dir, `${cliName}.${shell}`)
}

export function mergeSubVerbs(apiVerbs: readonly string[]): SubVerbs {
  const merged: Record<string, readonly string[]> = { ...SUBCOMMAND_VERBS, api: apiVerbs, completions: SHELLS }
  return Object.keys(merged)
    .sort()
    .map((command) => [command, merged[command] ?? []] as const)
}

export function generateCompletions(shell: ShellKind, cliName: ProductCliName, subVerbs: SubVerbs): string {
  return shell === "bash"
    ? generateBashCompletions(cliName, subVerbs)
    : shell === "zsh"
      ? generateZshCompletions(cliName, subVerbs)
      : generateFishCompletions(cliName, subVerbs)
}

function generateBashCompletions(cliName: ProductCliName, subVerbs: SubVerbs): string {
  const subcommands = TOP_LEVEL_SUBCOMMANDS.join(" ")
  const fn = `_${cliName}`

  return [
    `# ${cliName} bash completions`,
    `# Source: ${cliName} completions bash`,
    "",
    `${fn}() {`,
    "    local cur prev",
    "    COMPREPLY=()",
    '    cur="${COMP_WORDS[COMP_CWORD]}"',
    '    prev="${COMP_WORDS[COMP_CWORD-1]}"',
    "    if [[ ${COMP_CWORD} -eq 1 ]]; then",
    `        COMPREPLY=( $(compgen -W "${subcommands}" -- "\${cur}") )`,
    "        return",
    "    fi",
    "    if [[ ${COMP_CWORD} -eq 2 ]]; then",
    '        case "${prev}" in',
    ...subVerbs.map(
      ([command, verbs]) => `            ${command}) COMPREPLY=( $(compgen -W "${verbs.join(" ")}" -- "\${cur}") ) ;;`,
    ),
    "        esac",
    "    fi",
    "}",
    `complete -o default -F ${fn} ${cliName}`,
    "",
  ].join("\n")
}

function generateZshCompletions(cliName: ProductCliName, subVerbs: SubVerbs): string {
  const subcommandsList = TOP_LEVEL_SUBCOMMANDS.map((s) => `"${s}"`).join(" ")
  const fn = `_${cliName}`

  return [
    `#compdef ${cliName}`,
    `# ${cliName} zsh completions`,
    `# Source: ${cliName} completions zsh`,
    "",
    `${fn}() {`,
    "    local -a subcommands verbs",
    `    subcommands=(${subcommandsList})`,
    "",
    "    if (( CURRENT == 2 )); then",
    "        _describe -t commands 'subcommand' subcommands",
    "        return",
    "    fi",
    "",
    "    verbs=()",
    '    case "${words[2]}" in',
    ...subVerbs.map(([command, verbs]) => `        ${command}) verbs=(${verbs.map((v) => `"${v}"`).join(" ")}) ;;`),
    "    esac",
    "    if (( CURRENT == 3 && ${#verbs} > 0 )); then",
    "        _describe -t verbs 'verb' verbs",
    "    fi",
    "}",
    "",
    "# Autoloaded from $fpath -> run as the completion function;",
    "# sourced directly -> register with compdef instead.",
    `if [ "\${funcstack[1]}" = "${fn}" ]; then`,
    `    ${fn} "$@"`,
    "elif (( $+functions[compdef] )); then",
    `    compdef ${fn} ${cliName}`,
    "fi",
    "",
  ].join("\n")
}

function generateFishCompletions(cliName: ProductCliName, subVerbs: SubVerbs): string {
  const lines = [
    ...TOP_LEVEL_SUBCOMMANDS.map((s) => `complete -c ${cliName} -f -n __fish_use_subcommand -a ${s}`),
    ...subVerbs.map(([command, verbs]) => {
      const list = verbs.join(" ")
      return `complete -c ${cliName} -f -n "__fish_seen_subcommand_from ${command}; and not __fish_seen_subcommand_from ${list}" -a "${list}"`
    }),
  ]
  return `# ${cliName} fish completions\n# Source: ${cliName} completions fish\n\n${lines.join("\n")}\n`
}
