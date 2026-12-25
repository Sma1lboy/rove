import { DESCRIPTION_MAX, descriptionLength } from "@sma1lboy/rove-core/bots/home/description.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { dialog } from "../ui.ts"
import { TextDialog } from "../ui/controls/dialogs.tsx"

export const editBotAbout = (model: AppModel, task: TaskRow): void =>
  dialog.set(
    <TextDialog
      title={t("bots.describe")}
      initial={task.botAbout?.text ?? ""}
      placeholder={t("bots.describeHint", { max: DESCRIPTION_MAX })}
      submitLabel={t("dialog.save")}
      allowEmpty
      onSubmit={async (text) => {
        const over = descriptionLength(text) - DESCRIPTION_MAX
        if (over > 0) throw new Error(t("bots.describeLong", { max: DESCRIPTION_MAX, over }))
        if (text === (task.botAbout?.text ?? "")) return
        await model.act("bots.describe", { taskId: task.id, text })
      }}
    />,
  )

export function BotAboutLine({ model, task }: { model: AppModel; task: TaskRow }) {
  const text = task.botAbout?.text
  if (task.machine) return null
  return (
    <div className="flex min-w-0 items-start gap-1 text-meta text-muted-foreground" data-bot-about="">
      {text && <span className="min-w-0 break-words">{text}</span>}
      <Button
        variant="icon"
        className="-my-1 shrink-0"
        aria-label={t("bots.describe")}
        title={t("bots.describe")}
        onClick={() => editBotAbout(model, task)}
      >
        <Icon name="edit" size="xs" />
      </Button>
    </div>
  )
}
