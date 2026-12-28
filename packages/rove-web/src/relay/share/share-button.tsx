import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton } from "@sma1lboy/rove-ui/phone.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { dialog } from "../../ui.ts"
import { GuestShareDialog } from "./guest-share-dialog.tsx"

export const canShare = (task: TaskRow): boolean => !task.archived && !task.machine

export const openShare = (model: AppModel, task: TaskRow): void =>
  dialog.set(<GuestShareDialog model={model} task={task} />)

export function ShareButton({ model, task, narrow }: { model: AppModel; task: TaskRow; narrow?: boolean }) {
  if (!canShare(task)) return null
  if (narrow)
    return (
      <GlassButton kind="share" label={t("guest.menuShare")} onClick={() => openShare(model, task)}>
        <Icon name="share" size="lg" />
      </GlassButton>
    )
  return (
    <Button
      variant="row"
      className={iconButton()}
      title={t("guest.menuShare")}
      aria-label={t("guest.menuShare")}
      aria-haspopup="dialog"
      data-share-open
      onClick={() => openShare(model, task)}
    >
      <Icon name="share" size="md" />
    </Button>
  )
}
