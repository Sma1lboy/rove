import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { parseUnifiedDiff } from "../diff/diff.ts"
import { t } from "../i18n/index.ts"
import { requestRemembered } from "../lib/remembered.ts"
import { openDiff, openFile } from "../panels/panel-state.ts"

export function OtherViewLink(props: { taskId: string; path: string; file: boolean; beside?: boolean }) {
  const open = () =>
    props.file
      ? openDiff({ taskId: props.taskId, path: props.path, scope: "working" })
      : openFile(props.taskId, props.path, undefined, "code")
  const label = t(props.file ? "preview.modeDiff" : "preview.modeFile")
  if (props.beside)
    return (
      <Button variant="pill" hit="tight" className="ml-auto" onClick={open}>
        {label}
      </Button>
    )
  return (
    <div className="flex flex-none items-center gap-3 px-2 pt-2 font-sans text-meta">
      <Button hit="tight" onClick={open}>
        {label}
      </Button>
    </div>
  )
}

export function useChangedLines(
  client: BridgeClient,
  taskId: string,
  path: string,
  on: boolean,
  reload: number,
): ReadonlySet<number> | null {
  const [lines, setLines] = useState<ReadonlySet<number> | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload is the refresh trigger.
  useEffect(() => {
    if (!on) return
    let live = true
    requestRemembered<{ kind?: string; text?: string }>(client, "diff.file", { taskId, path, scope: "working" }).then(
      (data) => {
        if (!live) return
        const rows = data.kind === "diff" && typeof data.text === "string" ? parseUnifiedDiff(data.text, path) : []
        setLines(new Set(rows.flatMap((row) => (row.kind === "add" && row.newNo !== null ? [row.newNo] : []))))
      },
      () => live && setLines(null),
    )
    return () => {
      live = false
    }
  }, [client, taskId, path, on, reload])
  return on ? lines : null
}
