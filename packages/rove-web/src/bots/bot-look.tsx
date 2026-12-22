import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { SECTION_HEAD } from "@sma1lboy/rove-ui/section.tsx"
import { Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { useCallback, useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import { markScrolling } from "../lib/scroll-reveal.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { closeDialog, dialog, toast } from "../ui.ts"
import {
  BOT_AVATAR_NEW,
  BOT_DIALOG_BODY,
  BOT_EMPTY,
  BOT_LOOK,
  BOT_LOOK_GRID,
  BOT_LOOK_SCROLL,
  BOT_LOOK_SWATCHES,
  botLookColor,
  botLookFade,
  botLookPart,
  botLookSwatch,
  botLookWrap,
} from "../ui/chat/bot.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { NB_LOOK_BODY } from "../ui/phone/bot-new.ts"
import { ACCS, type BotLook, HAIRS, HAIR_COLORS, visibleLook, warmBotParts } from "./bots.ts"
import { botFaces, loadBotFace } from "./face/face-cache.ts"

const NOBODY = { repo: "" }
const SCROLL_EPS = 2
export const FIRST_LOOK: BotLook = { hair: "short", color: HAIR_COLORS[0] }

export function BotLookPicker(props: { look: BotLook | null; onChange: (look: BotLook) => void }) {
  const look = visibleLook(props.look ?? FIRST_LOOK)
  const custom = look.color !== undefined && !HAIR_COLORS.includes(look.color)
  const { onChange } = props
  const acc = look.acc ?? []
  const scrollRef = useRef<HTMLDivElement>(null)
  const flashedRef = useRef(false)
  const [edge, setEdge] = useState({ top: false, bottom: false })
  const syncScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const top = el.scrollTop > SCROLL_EPS
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - SCROLL_EPS
    if (bottom && !flashedRef.current) {
      flashedRef.current = true
      markScrolling(el)
    }
    setEdge((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }))
  }, [])
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    syncScroll()
    const observer = new ResizeObserver(syncScroll)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [syncScroll])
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
    <div className={botLookWrap(edge.bottom)}>
      <div ref={scrollRef} className={BOT_LOOK_SCROLL} onScroll={syncScroll}>
        <div className={BOT_LOOK}>
          <h4 className={SECTION_HEAD}>{t("bots.hair")}</h4>
          <div className={BOT_LOOK_GRID}>
            {part("none", !look.hair, { ...look, hair: undefined }, {})}
            {part("helmet", look.hair === "helmet", { ...look, hair: "helmet" }, { hair: "helmet", color: look.color })}
            {HAIRS.map((hair) => part(hair, look.hair === hair, { ...look, hair }, { hair, color: look.color }))}
          </div>
          <h4 className={SECTION_HEAD}>{t("bots.hairColor")}</h4>
          <div className={BOT_LOOK_SWATCHES}>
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
            <label className={botLookColor(custom)} style={{ backgroundColor: custom ? look.color : undefined }}>
              <input
                type="color"
                aria-label={t("bots.customColor")}
                title={t("bots.customColor")}
                className="size-full cursor-pointer opacity-0"
                value={look.color ?? "#5a3a30"}
                onChange={(event) => onChange({ ...look, color: event.currentTarget.value })}
              />
            </label>
          </div>
          <h4 className={SECTION_HEAD}>{t("bots.acc")}</h4>
          <div className={BOT_LOOK_GRID}>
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
      </div>
      <div className={botLookFade("top", edge.top)} aria-hidden="true" />
      <div className={botLookFade("bottom", edge.bottom)} aria-hidden="true" />
    </div>
  )
}

export function LookSheet(props: { look: BotLook; onChange: (look: BotLook) => void; onClose: () => void }) {
  return (
    <Sheet label={t("bots.faceEdit")} title={t("bots.faceEdit")} onClose={props.onClose}>
      {(close) => (
        <>
          <BotAvatar task={NOBODY} className={BOT_AVATAR_NEW} face={{ images: {}, look: props.look }} followEyes />
          <div className={NB_LOOK_BODY} data-look-sheet>
            <BotLookPicker look={props.look} onChange={props.onChange} />
          </div>
          <div className="px-3">
            <SheetRow tone="action" onClick={close}>
              {t("dialog.done")}
            </SheetRow>
          </div>
        </>
      )}
    </Sheet>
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
      <div className={BOT_DIALOG_BODY}>
        <BotAvatar task={task} className={BOT_AVATAR_NEW} followEyes />
        {face?.images.idle ? (
          <p className={BOT_EMPTY}>{t("bots.faceOwn")}</p>
        ) : (
          <BotLookPicker look={face?.look ?? null} onChange={setLook} />
        )}
        <div className={ACTIONS}>
          <Button tone="primary" onClick={closeDialog}>
            {t("dialog.close")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export function openBotLook(model: AppModel, task: TaskRow): void {
  warmBotParts()
  void loadBotFace(model, task.id)
  dialog.set(<BotLookDialog model={model} task={task} />)
}
