import { relaunchSelf } from "@sma1lboy/rove-api/cli/self-relaunch.ts"
import type { RoveOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type RestorableRenderer, restoreTerminal } from "@sma1lboy/rove-core/lib/pure/display/restore-terminal.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { hasRestartableDaemon, removeTasksFileForReset } from "../../../tui/component/settings-dialog/actions-core"
import type { KVContext } from "../../context/kv"
import { t } from "../../i18n"
import type { DialogContext } from "../../ui/dialog"
import { DialogConfirm } from "../../ui/dialog-confirm"

export { hasRestartableDaemon } from "../../../tui/component/settings-dialog/actions-core"

export async function confirmResetState(
  dialog: DialogContext,
  kv: KVContext,
  renderer: RestorableRenderer | null | undefined,
): Promise<void> {
  const ok = await DialogConfirm.show(
    dialog,
    t("settings.reset.title"),
    t("settings.reset.body"),
    "cancel",
    undefined,
    { danger: true },
  )
  if (ok !== true) return
  if (!kv.clear()) {
    await DialogConfirm.show(dialog, t("settings.reset.failedTitle"), t("settings.reset.failedBody"), "cancel")
    return
  }
  removeTasksFileForReset()
  await restoreTerminal(renderer)
  process.stderr.write(`${t("settings.reset.done")}\n`)
  process.exit(0)
}

export async function confirmRestartDaemon(
  dialog: DialogContext,
  orchestrator: RoveOrchestrator | undefined,
  renderer: RestorableRenderer | null | undefined,
): Promise<void> {
  if (!hasRestartableDaemon(orchestrator)) return
  const ok = await DialogConfirm.show(dialog, t("settings.restart.title"), t("settings.restart.body"), "cancel")
  if (ok !== true) return
  try {
    await orchestrator.restartDaemon()
  } catch (err) {
    await DialogConfirm.show(dialog, t("settings.restart.failedTitle"), errorMessage(err), "cancel")
    return
  }
  await relaunchSelf({ renderer, notice: t("settings.restart.done") })
}

export function reloadSettingsStatus(kv: KVContext): string {
  const result = kv.reload()
  if (!result.ok) {
    const error = result.error instanceof Error ? result.error.message : String(result.error)
    return t("settings.dev.reloadFailed", { error })
  }
  return result.changed === 0
    ? t("settings.dev.reloadUnchanged")
    : t("settings.dev.reloadDone", { count: result.changed })
}

export async function installEngineHooks(): Promise<void> {
  try {
    const { ensureGlobalRoveHooks } = await import("@sma1lboy/rove-api/cli/hook-cmd.ts")
    await ensureGlobalRoveHooks({ quiet: true })
  } catch {}
}

export async function uninstallEngineHooks(): Promise<void> {
  try {
    const { activityHookAdapters } = await import("@sma1lboy/rove-core/engine/hooks/hook-adapter.ts")
    await Promise.all(
      activityHookAdapters().map(async (adapter) => {
        try {
          await adapter.removeActivityHooks(adapter.globalSettingsPath())
        } catch {}
      }),
    )
  } catch {}
}
