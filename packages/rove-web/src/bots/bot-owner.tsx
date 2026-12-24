import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useSelector } from "../store.ts"
import { closeDialog, dialog, toast } from "../ui.ts"
import { BOT_AVATAR_NEW, BOT_DIALOG_BODY } from "../ui/chat/bot.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { BotLookPicker } from "./bot-look.tsx"
import type { BotLook } from "./bots.ts"
import { botFaces } from "./face/face-cache.ts"

const OWNER = "owner"
const NOBODY = { repo: "" }
export const OWNER_LOOK: BotLook = { character: "fred" }

function keep(look: BotLook | null): void {
  const { [OWNER]: _, ...rest } = botFaces.get()
  botFaces.set(look ? { ...rest, [OWNER]: { images: {}, look } } : rest)
}

export function loadOwnerFace(model: AppModel): void {
  void model.client
    .request<{ look?: BotLook }>("bots.ownerLook" as never, {})
    .then((got) => keep(got.look ?? null))
    .catch(() => {})
}

const OWNER_FACE = { images: {}, look: OWNER_LOOK }

export function OwnerAvatar({ className, followEyes }: { className: string; followEyes?: boolean }) {
  const face = useSelector(botFaces, (faces) => faces[OWNER])
  return <BotAvatar task={NOBODY} className={className} face={face?.look ? face : OWNER_FACE} followEyes={followEyes} />
}

function OwnerLookDialog({ model }: { model: AppModel }) {
  const look = useSelector(botFaces, (faces) => faces[OWNER]?.look)
  const set = (next: BotLook | null): void => {
    keep(next)
    model.client
      .request("bots.ownerLookSet" as never, { look: next })
      .catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
  }
  return (
    <DialogShell title={t("bots.ownerFace")}>
      <div className={BOT_DIALOG_BODY} data-owner-look="">
        <OwnerAvatar className={BOT_AVATAR_NEW} followEyes />
        <BotLookPicker look={look ?? OWNER_LOOK} onChange={set} />
        <div className={ACTIONS}>
          <Button disabled={!look} data-owner-look-reset="" onClick={() => set(null)}>
            {t("bots.ownerFaceReset")}
          </Button>
          <Button tone="primary" onClick={closeDialog}>
            {t("dialog.close")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export function openOwnerLook(model: AppModel): void {
  dialog.set(<OwnerLookDialog model={model} />)
}
