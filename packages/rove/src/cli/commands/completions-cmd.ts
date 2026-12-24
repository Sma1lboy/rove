import { existsSync, readFileSync } from "node:fs"
import type { ProductCliName } from "@sma1lboy/rove-core/product.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { generateCompletions, isShellKind, mergeSubVerbs, shippedCompletionsPath } from "../completion-scripts.ts"

const HELP_WORDS = ["--help", "-h", "help"]

export interface CompletionsCommandDeps {
  readonly shippedDir?: string
  readonly home?: string
}

export function completionUsage(cliName: ProductCliName = ROVE_PRODUCT_NAME): string {
  return [
    `Usage: ${cliName} completions <bash|zsh|fish> [--path|--install]`,
    "",
    `Print a shell completion script for ${cliName}, or locate the copy shipped`,
    "with this install.",
    "",
    `  ${cliName} completions zsh --path      print the shipped script's path`,
    `  ${cliName} completions zsh --install   hook it into your shell config`,
    "",
    "Install:",
    `  zsh   source <(${cliName} completions zsh)     # one-off, or in ~/.zshrc after compinit`,
    "        # with no process start per shell — what the first-run wizard writes:",
    `        #   ${cliName} completions zsh --install`,
    `  bash  ${cliName} completions bash --install    # appends to ~/.bashrc`,
    `  fish  ${cliName} completions fish --install    # writes ~/.config/fish/completions/${cliName}.fish`,
    "        # the manual way, any shell:",
    `        #   ${cliName} completions zsh > ~/.zsh/completions/_${cliName}`,
    "        #   fpath=(~/.zsh/completions $fpath)   # in ~/.zshrc, BEFORE compinit",
    "        #   rm -f ~/.zcompdump && exec zsh      # rebuild the completion cache",
    "",
  ].join("\n")
}

export async function runCompletionsSubcommand(
  rest: readonly string[],
  cliName: ProductCliName = ROVE_PRODUCT_NAME,
  deps: CompletionsCommandDeps = {},
): Promise<void> {
  const usage = completionUsage(cliName)
  const fail: (message: string) => never = (message) => {
    process.stderr.write(`${cliName} completions: ${message}\n\n${usage}`)
    process.exit(2)
  }

  if (rest.some((arg) => HELP_WORDS.includes(arg))) {
    process.stdout.write(usage)
    return
  }

  const flags = rest.filter((arg) => arg.startsWith("-"))
  const shells = rest.filter((arg) => !arg.startsWith("-"))
  const unknownFlag = flags.find((flag) => flag !== "--path" && flag !== "--install")
  if (unknownFlag) fail(`unknown option "${unknownFlag}"`)
  if (new Set(flags).size > 1) fail("--path and --install are different things; pass one")
  const shell = shells.length === 1 ? shells[0] : undefined
  if (!isShellKind(shell)) fail(`unknown shell "${shells.join(" ")}"`)

  const scriptPath = shippedCompletionsPath(shell, cliName, deps.shippedDir)
  const shipped = existsSync(scriptPath) ? scriptPath : null

  if (flags[0] === "--path") {
    if (!shipped) {
      fail(
        `no pre-generated ${shell} script at ${scriptPath}\n` +
          `${cliName} completions ${shell}    # print the script to stdout instead`,
      )
    }
    process.stdout.write(`${shipped}\n`)
    return
  }

  if (flags[0] === "--install") {
    const [{ installCompletions, settleWelcomeInstall }, { t }] = await Promise.all([
      import("../onboarding/onboarding.ts"),
      import("@sma1lboy/rove-core/i18n/index.ts"),
    ])
    const completion = installCompletions(shell, deps.home, cliName, shipped)
    settleWelcomeInstall("completions", shell)
    const line = completion.installed ? "onboarding.appliedCompletions" : "onboarding.keptCompletions"
    process.stdout.write(`${t(line, { path: completion.path })}\n`)
    return
  }

  if (shipped) {
    process.stdout.write(readFileSync(shipped, "utf8"))
    return
  }
  const { API_VERBS } = await import("@sma1lboy/rove-api/cli/api/verbs/verbs.ts")
  process.stdout.write(generateCompletions(shell, cliName, mergeSubVerbs(API_VERBS)))
}
