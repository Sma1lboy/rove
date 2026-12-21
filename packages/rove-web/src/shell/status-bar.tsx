import { LINK } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { memo, useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { type AppModel, selectedRow } from "../model.ts"
import { useStore } from "../store.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { TP_STATUS_BAR } from "../ui/pages/theme-package.ts"
import { STATUS_BAR, connDot } from "../ui/shell/shell.ts"

const CONNECTING_GRACE_MS = 1500
export const DOWN_GRACE_MS = 8000

export function useDownFor(client: BridgeClient, ms: number): boolean {
  const down = useStore(client.conn).state !== "open"
  const [late, setLate] = useState(false)
  useEffect(() => {
    setLate(false)
    if (!down) return
    const timer = window.setTimeout(() => setLate(true), ms)
    return () => window.clearTimeout(timer)
  }, [down, ms])
  return down && late
}

export const StatusBar = memo(function StatusBar({ model, narrow }: { model: AppModel; narrow: boolean }) {
  const client = model.client
  const conn = useStore(client.conn)
  const pack = useActiveThemePackage()
  const ms = !narrow && conn.state === "connecting" ? CONNECTING_GRACE_MS : DOWN_GRACE_MS
  const late = useDownFor(client, ms)
  const mode = pack?.manifest.layout?.statusBar ?? "auto"
  const customStatusSlot = Boolean(pack?.manifest.slots?.["status.bar"])
  if (mode === "hidden" && !late) return null
  if (!late && mode !== "always" && !customStatusSlot) return null
  return <StatusBarBody model={model} late={late} />
})

function StatusBarBody({ model, late }: { model: AppModel; late: boolean }) {
  const client = model.client
  const conn = useStore(client.conn)
  const payload = useStore(model.tasks)
  const selection = useStore(model.selection)
  const task = selectedRow(payload, selection.taskId)

  const diffStats =
    task?.changes && !("unreadable" in task.changes)
      ? { files: 0, added: task.changes.added, removed: task.changes.deleted }
      : undefined
  const defaultBar = late ? (
    <footer className={STATUS_BAR}>
      <span className={connDot(conn.state === "retrying")} />
      <span>{conn.state === "retrying" ? t("status.retrying", { count: conn.failures }) : t("status.connecting")}</span>
      {conn.state === "retrying" && (
        <button type="button" className={LINK} onClick={() => client.retryNow()}>
          {t("status.retry")}
        </button>
      )}
    </footer>
  ) : (
    <footer className={TP_STATUS_BAR}>
      <span>{conn.state}</span>
      {task?.label && <span className="truncate text-ink">{task.label}</span>}
      {task?.branch && <span className="truncate">{task.branch}</span>}
      {task?.engine?.name && <span>{task.engine.name}</span>}
    </footer>
  )

  return (
    <ThemeSlot
      slot="status.bar"
      data={{
        connection: conn.state === "open" ? "open" : conn.state === "retrying" ? "retrying" : "connecting",
        failures: conn.failures,
        taskTitle: task?.label,
        branch: task?.branch,
        engineName: task?.engine?.name,
        statusKind: task?.rowStatus?.kind,
        diffStats,
        usageSummary: "",
        onRetry: () => client.retryNow(),
      }}
      fallback={defaultBar}
    />
  )
}
