import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { useRemoval, useRename } from "./machine-work.ts"
import type { MachineRow } from "./machines-view.tsx"

interface ManageProps {
  readonly model: AppModel
  readonly row: MachineRow
  readonly onClose: () => void
}

export function RenameMachine({ model, row, onClose }: ManageProps) {
  const { name, setName, busy, error, save } = useRename(model, row, onClose)
  return (
    <Arrive fresh plain leave={() => true}>
      <form
        className="flex flex-col gap-1.5 pt-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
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
  const { busy, error, remove, title, body } = useRemoval(model, row, tasks, onClose)
  return (
    <>
      <ConfirmInline
        title={title}
        body={body}
        action={t("machines.removeYes")}
        busy={busy}
        onCancel={onClose}
        onConfirm={() => void remove()}
      />
      <ErrorLine>{error}</ErrorLine>
    </>
  )
}
