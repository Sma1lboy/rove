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
import { BODY_COLORS, SHAPE_IDS, plushOf } from "./bot-plush.ts"
import type { BotLook } from "./bots.ts"
import { botFaces, loadBotFace } from "./face/face-cache.ts"

const NOBODY = { repo: "" }
const SCROLL_EPS = 2
export const FIRST_LOOK: BotLook = { shape: "circle", color: "#f08a24" }

export function BotLookPicker(props: { look: BotLook | null; repo?: string; onChange: (look: BotLook) => void }) {
  const { onChange } = props
  const look = props.look ?? {}
  const plush = plushOf(props.repo ?? "", look)
  const own = { shape: plush.shape, color: plush.color }
  const custom = !plush.character && !BODY_COLORS.includes(plush.color)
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
  const part = (label: string, on: boolean, next: BotLook) => (
    <Button
      variant="row"
      key={label}
      className={botLookPart(on)}
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={() => onChange(next)}
    >
      <BotAvatar task={NOBODY} className="block size-full" face={{ images: {}, look: next }} still />
    </Button>
  )
  return (
    <div className={botLookWrap(edge.bottom)}>
      <div ref={scrollRef} className={BOT_LOOK_SCROLL} onScroll={syncScroll}>
        <div className={BOT_LOOK}>
          <h4 className={SECTION_HEAD}>{t("bots.lookShape")}</h4>
          <div className={BOT_LOOK_GRID}>
            {SHAPE_IDS.map((shape) =>
              part(t(`bots.shape_${shape}`), !plush.character && plush.shape === shape, { ...own, shape }),
            )}
          </div>
          <h4 className={SECTION_HEAD}>{t("bots.lookColor")}</h4>
          <div className={BOT_LOOK_SWATCHES}>
            {BODY_COLORS.map((color) => (
              <Button
                variant="row"
                key={color}
                className={botLookSwatch(!plush.character && plush.color === color)}
                style={{ backgroundColor: color }}
                aria-label={color}
                aria-pressed={!plush.character && plush.color === color}
                onClick={() => onChange({ ...own, color })}
              />
            ))}
            <label className={botLookColor(custom)} style={{ backgroundColor: custom ? plush.color : undefined }}>
              <input
                type="color"
                aria-label={t("bots.customColor")}
                title={t("bots.customColor")}
                className="size-full cursor-pointer opacity-0"
                value={plush.color}
                onChange={(event) => onChange({ ...own, color: event.currentTarget.value })}
              />
            </label>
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
  const settled = useRef<BotLook | undefined>(face?.look)
  const choice = useRef(0)
  const inFlight = useRef(0)
  const setLook = (look: BotLook): void => {
    const faces = botFaces.get()
    if (inFlight.current === 0) settled.current = faces[task.id]?.look
    const mine = ++choice.current
    inFlight.current++
    botFaces.set({ ...faces, [task.id]: { images: faces[task.id]?.images ?? {}, look } })
    model.client
      /* act-ok: 1 look is kept before the reply */
      .request("bots.lookSet" as never, { taskId: task.id, look })
      .then(() => {
        settled.current = look
      })
      .catch((err) => {
        toast(err instanceof Error ? err.message : String(err))
        if (choice.current !== mine) return
        const current = botFaces.get()
        const { look: _, ...rest } = current[task.id] ?? { images: {} }
        botFaces.set({ ...current, [task.id]: settled.current ? { ...rest, look: settled.current } : rest })
      })
      .finally(() => {
        inFlight.current--
      })
  }
  return (
    <DialogShell title={t("bots.faceEdit")}>
      <div className={BOT_DIALOG_BODY}>
        <BotAvatar task={task} className={BOT_AVATAR_NEW} followEyes />
        {face?.images.idle ? (
          <p className={BOT_EMPTY}>{t("bots.faceOwn")}</p>
        ) : (
          <>
            <BotLookPicker look={face?.look ?? null} repo={task.repo} onChange={setLook} />
            <p className={BOT_EMPTY}>{t("bots.faceBring")}</p>
          </>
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
  void loadBotFace(model, task.id)
  dialog.set(<BotLookDialog model={model} task={task} />)
}
