import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { ACCS, type BotLook, HAIRS, HAIR_COLORS, botFaces, loadBotFace } from "./bots.ts"
import { DialogShell } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { closeDialog, dialog, toast } from "./ui.ts"
import { BOT_AVATAR_NEW, BOT_EMPTY, BOT_HEAD, BOT_LOOK, BOT_LOOK_ROW, botLookPart, botLookSwatch } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { DIALOG_BODY } from "./ui/overlay.ts"

const NOBODY = { repo: "" }
export const FIRST_LOOK: BotLook = { hair: "short", color: HAIR_COLORS[0] }

export function BotLookPicker(props: { look: BotLook | null; onChange: (look: BotLook) => void }) {
  const look = props.look ?? FIRST_LOOK
  const { onChange } = props
  const acc = look?.acc ?? []
  const part = (id: string, on: boolean, next: BotLook, show: BotLook) => (
    <Button
      variant="row"
      key={id}
      className={botLookPart(on)}
      aria-label={t(`bots.part_${id}`)}
      title={t(`bots.part_${id}`)}
      aria-pressed={on}
      onClick={() => onChange(next)}
    >
      <BotAvatar task={NOBODY} className="block size-full" face={{ images: {}, look: show }} />
    </Button>
  )
  return (
    <div className={BOT_LOOK}>
      <h4 className={BOT_HEAD}>{t("bots.hair")}</h4>
      <div className={BOT_LOOK_ROW}>
        {part("none", !look.hair, { ...look, hair: undefined }, {})}
        {HAIRS.map((hair) => part(hair, look.hair === hair, { ...look, hair }, { hair, color: look.color }))}
      </div>
      <h4 className={BOT_HEAD}>{t("bots.hairColor")}</h4>
      <div className={BOT_LOOK_ROW}>
        {HAIR_COLORS.map((color) => (
          <Button
            variant="row"
            key={color}
            className={botLookSwatch(look.color === color)}
            style={{ backgroundColor: color }}
            aria-label={color}
            aria-pressed={look.color === color}
            onClick={() => onChange({ ...look, color })}
          />
        ))}
      </div>
      <h4 className={BOT_HEAD}>{t("bots.acc")}</h4>
      <div className={BOT_LOOK_ROW}>
        {ACCS.map((id) =>
          part(
            id,
            acc.includes(id),
            { ...look, acc: acc.includes(id) ? acc.filter((a) => a !== id) : [...acc, id] },
            { acc: [id] },
          ),
        )}
      </div>
    </div>
  )
}

function BotLookDialog({ model, task }: { model: AppModel; task: TaskRow }) {
  const face = useStore(botFaces)[task.id]
  const setLook = (look: BotLook): void => {
    botFaces.set({ ...botFaces.get(), [task.id]: { images: face?.images ?? {}, look } })
    model.client
      .request("bots.lookSet" as never, { taskId: task.id, look })
      .catch((err) => toast(err instanceof Error ? err.message : String(err)))
  }
  return (
    <DialogShell title={t("bots.faceEdit")}>
      <div className={DIALOG_BODY}>
        <BotAvatar task={task} className={BOT_AVATAR_NEW} followEyes />
        {face?.images.idle ? (
          <p className={BOT_EMPTY}>{t("bots.faceOwn")}</p>
        ) : (
          <BotLookPicker look={face?.look ?? null} onChange={setLook} />
        )}
        <Button variant="filled" className="self-end" onClick={closeDialog}>
          {t("dialog.close")}
        </Button>
      </div>
    </DialogShell>
  )
}

export function openBotLook(model: AppModel, task: TaskRow): void {
  void loadBotFace(model, task.id)
  dialog.set(<BotLookDialog model={model} task={task} />)
}
