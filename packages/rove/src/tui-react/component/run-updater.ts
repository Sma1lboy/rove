import { spawnSync } from "node:child_process"
import { updatePlan, updaterShellFailureHint } from "@sma1lboy/rove-core/lib/node/process/updater-shell.ts"
import { type RestorableRenderer, restoreTerminal } from "@sma1lboy/rove-core/lib/pure/display/restore-terminal.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"

type UpdaterT = (key: string, params?: Record<string, string>) => string

function waitForKeypress(): Promise<void> {
  if (!process.stdin.isTTY) return Promise.resolve()
  return new Promise((resolve) => {
    const stdin = process.stdin
    const done = () => {
      stdin.off("data", done)
      stdin.setRawMode?.(false)
      stdin.pause()
      resolve()
    }
    stdin.setRawMode?.(true)
    stdin.resume()
    stdin.once("data", done)
  })
}

export async function runShellUpdater(opts: {
  renderer: RestorableRenderer | null
  t: UpdaterT
  targetLabel: string
  target: string
}): Promise<never> {
  await restoreTerminal(opts.renderer)
  process.stdout.write(`\nrove ${CURRENT_VERSION} -> ${opts.targetLabel}\n`)
  const plan = updatePlan(opts.target)
  process.stdout.write(`running: ${plan.display}\n\n`)
  const result = spawnSync(plan.command, plan.args, { stdio: "inherit" })
  const code = result.status ?? (result.error ? 1 : 0)
  if (result.error) {
    process.stderr.write(`\nrove update: failed to start updater (${plan.command}): ${result.error.message}\n`)
    const hint = updaterShellFailureHint()
    if (hint) process.stderr.write(hint)
  }
  process.stdout.write(
    code === 0
      ? `\n${opts.t("update.updateComplete")}\n`
      : `\n${opts.t("update.updateFailed", { code: String(code) })}\n`,
  )
  process.stdout.write(opts.t("update.pressAnyKey"))
  await waitForKeypress()
  process.exit(code)
}
