import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { removalLines } from "./machines-overview.ts"
import type { MachineRow } from "./machines-view.tsx"

const errText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

interface ManageProps {
  readonly model: AppModel
  readonly row: MachineRow
  readonly onClose: () => void
}

export function RenameMachine({ model, row, onClose }: ManageProps) {
  const [name, setName] = useState(row.hostLabel || row.alias)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const save = async () => {
    setBusy(true)
    try {
      await model.client.request("machines.rename", { machine: row.alias, name: name.trim() })
      await requestRemembered(model, "machines.list").catch(() => {})
      onClose()
    } catch (err) {
      setBusy(false)
      setError(t("machines.renameFailed", { message: errText(err) }))
    }
  }
  return (
    <Arrive fresh plain leave={() => true}>
      <form
        className="flex flex-col gap-1.5 pt-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) void save()
        }}
      >
        <div className="flex items-center gap-2">
          <input
            className={INPUT}
            // biome-ignore lint/a11y/noAutofocus: the person just pressed Rename
            autoFocus
            aria-label={t("machines.name")}
            placeholder={row.alias}
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return
              e.stopPropagation()
              onClose()
            }}
          />
          <Button className="flex-none" onClick={onClose}>
            {t("dialog.cancel")}
          </Button>
          <Button type="submit" tone="primary" className="flex-none" disabled={busy}>
            {t("machines.save")}
          </Button>
        </div>
        <ErrorLine>{error}</ErrorLine>
      </form>
    </Arrive>
  )
}

export function RemoveMachine({ model, row, tasks, onClose }: ManageProps & { tasks: readonly TaskRow[] }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const machine = row.hostLabel || row.alias
  const remove = async () => {
    setBusy(true)
    try {
      const out = await model.client.request<{ toldHost?: boolean }>("machines.remove", { machine: row.alias })
      toast(t(out.toldHost === false ? "machines.removedUntold" : "machines.removed", { machine }))
      await requestRemembered(model, "machines.list").catch(() => {})
      onClose()
    } catch (err) {
      setBusy(false)
      setError(t("machines.removeFailed", { message: errText(err) }))
    }
  }
  return (
    <>
      <ConfirmInline
        title={t("machines.removeTitle", { machine })}
        body={removalLines(tasks, row.alias)
          .map(([key, count]) => t(key, { machine, count }))
          .join(" ")}
        action={t("machines.removeYes")}
        busy={busy}
        onCancel={onClose}
        onConfirm={() => void remove()}
      />
      <ErrorLine>{error}</ErrorLine>
    </>
  )
}
