import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import type { ProductCliName } from "@sma1lboy/rove-core/product.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { loadStateFile, patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { OnboardingChoices } from "../../tui-react/onboarding/host.tsx"
import { type ShellKind, isShellKind, shippedCompletionsPath } from "../completion-scripts.ts"

const PENDING_COMPLETIONS_KEY = "welcomePendingCompletions"

export function detectShell(env: NodeJS.ProcessEnv = process.env): ShellKind | null {
  const shell = basename(env.SHELL ?? "")
  return shell === "zsh" || shell === "bash" || shell === "fish" ? shell : null
}

function completionHook(shell: ShellKind, cli: ProductCliName, shipped: string | null): string {
  if (shipped === null) return legacyCompletionHook(shell, cli)
  return shell === "fish"
    ? `test -f "${shipped}"; and source "${shipped}"`
    : `[ -f "${shipped}" ] && source "${shipped}"`
}

function legacyCompletionHook(shell: ShellKind, cli: ProductCliName): string {
  return shell === "fish"
    ? `${cli} completions fish | source`
    : `command -v ${cli} >/dev/null && source <(${cli} completions ${shell})`
}

function shippedScriptFor(shell: ShellKind, cli: ProductCliName): string | null {
  const path = shippedCompletionsPath(shell, cli)
  return existsSync(path) ? path : null
}

export interface CompletionInstall {
  readonly path: string
  readonly installed: boolean
}

export function installCompletions(
  shell: ShellKind,
  home: string = homedir(),
  cli: ProductCliName = ROVE_PRODUCT_NAME,
  shipped: string | null = shippedScriptFor(shell, cli),
): CompletionInstall {
  const hook = completionHook(shell, cli, shipped)
  if (shell === "fish") {
    const dir = join(home, ".config", "fish", "completions")
    const path = join(dir, `${cli}.fish`)
    mkdirSync(dir, { recursive: true })
    writeFileSync(path, `${hook}\n`)
    return { path, installed: true }
  }
  const rc = join(home, shell === "zsh" ? ".zshrc" : ".bashrc")
  const existing = existsSync(rc) ? readFileSync(rc, "utf8") : ""
  if (existing.includes(hook)) return { path: rc, installed: false }
  const legacy = legacyCompletionHook(shell, cli)
  if (existing.includes(legacy)) {
    writeFileSync(rc, existing.replace(legacy, hook))
    return { path: rc, installed: true }
  }
  if (existing.includes(`${cli} completions`)) return { path: rc, installed: false }
  appendFileSync(rc, `\n# ${cli} completions\n${hook}\n`)
  return { path: rc, installed: true }
}

export function recordWelcomeChoices(choices: OnboardingChoices, shell: ShellKind | null): void {
  try {
    patchStateFile({
      [PENDING_COMPLETIONS_KEY]: choices.completions && shell !== null ? shell : undefined,
      "welcomeInstall.completions": choices.completions ? { status: "queued" } : undefined,
    })
  } catch {}
}

export function runPendingWelcomeInstalls(): void {
  const state = loadStateFile()
  const shell = state[PENDING_COMPLETIONS_KEY]
  const pendingShell = typeof shell === "string" && isShellKind(shell) ? shell : null
  if (shell !== undefined && pendingShell === null) {
    process.stdout.write(
      "! Ignoring invalid pending completion shell; run rove completions --help to choose a supported shell.\n",
    )
    try {
      patchStateFile({
        [PENDING_COMPLETIONS_KEY]: undefined,
        "welcomeInstall.completions": { status: "failed", reason: "Unsupported shell" },
      })
    } catch {}
  }
  if (pendingShell === null) return

  const cli = ROVE_PRODUCT_NAME
  const out = (line: string) => process.stdout.write(`${line}\n`)
  const save = (patch: Record<string, unknown>) => {
    try {
      patchStateFile(patch)
    } catch {
      out("! Could not save setup results; check permissions before retrying.")
    }
  }
  const failed = (item: string, reason: string, command: string) => {
    save({ [`welcomeInstall.${item}`]: { status: "failed", reason } })
    out(t("onboarding.installFailed", { item, reason, command }))
  }
  if (pendingShell !== null) {
    try {
      const completion = installCompletions(pendingShell)
      save({
        [PENDING_COMPLETIONS_KEY]: undefined,
        "welcomeInstall.completions": { status: "succeeded" },
      })
      out(
        t(completion.installed ? "onboarding.appliedCompletions" : "onboarding.keptCompletions", {
          path: completion.path,
        }),
      )
    } catch (error) {
      failed(
        "completions",
        error instanceof Error ? error.message : String(error),
        `${cli} completions ${pendingShell} --install`,
      )
    }
  }
}

export function settleWelcomeInstall(item: "completions", shell?: ShellKind): void {
  const state = loadStateFile()
  if (state[PENDING_COMPLETIONS_KEY] !== shell) return
  try {
    patchStateFile({ [PENDING_COMPLETIONS_KEY]: undefined, [`welcomeInstall.${item}`]: { status: "succeeded" } })
  } catch {
    process.stderr.write("! Setup succeeded, but its queued state could not be saved. Check settings permissions.\n")
  }
}
