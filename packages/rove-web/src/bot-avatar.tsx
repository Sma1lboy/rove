import { IconCheck, IconDeviceLaptop, IconHeartFilled, IconQuestionMark } from "@tabler/icons-react"
import { type ReactNode, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import {
  BUILTIN_EYE_SPECS,
  BUILT_EYE_SPEC,
  BuiltFaceDone,
  BuiltFaceEyes,
  BuiltFaceWaiting,
  BuiltFaceWorking,
  BuiltinEyeOverlay,
} from "./bot-avatar-art.tsx"
import { useEyeGaze } from "./bot-eye-gaze.ts"
import { type BotAction, type BotFace, botAvatar, botBuiltinIndex, botFaces, botPart, isRoveBot } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { useSelector } from "./store.ts"
import { reducedMotion } from "./ui.ts"
import {
  BOT_FACE,
  BOT_FACE_BADGE,
  BOT_FACE_BODY,
  BOT_FACE_HAIR,
  BOT_FACE_ICON,
  BOT_FACE_LAYER,
  BOT_FACE_SHADE,
  BOT_FACE_UNKNOWN,
  BOT_PAT,
  BOT_PAT_BODY,
  BOT_PAT_HEART,
  botFaceBadge,
  botFaceMotion,
} from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"

const PAT_SQUASH = { scale: ["1 1", "1.08 0.84", "0.97 1.04", "1.04 0.92", "1 1"] }

export function BotPat({ children }: { children: ReactNode }) {
  const body = useRef<HTMLSpanElement>(null)
  const [pats, setPats] = useState(0)
  const pat = (): void => {
    setPats((n) => n + 1)
    if (reducedMotion()) return
    for (const a of body.current?.getAnimations() ?? []) a.cancel()
    body.current?.animate(PAT_SQUASH, { duration: 520, easing: "ease-out" })
  }
  return (
    <Button variant="row" className={BOT_PAT} onClick={pat} aria-label={t("bots.pat")} data-bot-pat="">
      <span ref={body} className={BOT_PAT_BODY}>
        {children}
      </span>
      {pats > 0 && <IconHeartFilled key={pats} className={BOT_PAT_HEART} aria-hidden="true" />}
    </Button>
  )
}

const BADGE = { working: IconDeviceLaptop, waiting: IconQuestionMark, done: IconCheck } as const

export function BotAvatar(props: {
  task: Pick<TaskRow, "repo"> & { id?: string }
  action?: BotAction
  className: string
  face?: BotFace
  followEyes?: boolean
}) {
  const { task, className, followEyes = false } = props
  const action = props.action ?? "idle"
  const kept = useSelector(botFaces, (faces) => (task.id ? faces[task.id] : undefined))
  const face = props.face ?? kept
  const own = face?.images[action]
  const unknown = !own && !face && Boolean(task.id) && !isRoveBot(task)
  const one = face?.images.idle
  const look = face?.look
  const builtin = !own && !unknown && !one && !look
  const built = !own && !unknown && !one && Boolean(look)
  const trackBuiltin = followEyes && builtin && action === "idle" && !reducedMotion()
  const trackBuilt = followEyes && built && (action === "idle" || action === "working")
  const builtinIndex = botBuiltinIndex(task)
  const { hostRef, gaze } = useEyeGaze(
    trackBuiltin || trackBuilt,
    builtin ? BUILTIN_EYE_SPECS[builtinIndex] : BUILT_EYE_SPEC,
  )
  if (own) return <img className={className} src={own} alt="" />
  if (unknown) return <span className={`${BOT_FACE_UNKNOWN} ${className}`} />
  if (builtin) {
    const src = botAvatar(task, action)
    if (!trackBuiltin) return <img className={className} src={src} alt="" />
    return (
      <span ref={hostRef} className={`${BOT_FACE} ${className}`} aria-hidden="true">
        <img className={BOT_FACE_LAYER} src={src} alt="" />
        <BuiltinEyeOverlay index={builtinIndex} gaze={gaze} />
      </span>
    )
  }
  const Badge = action === "idle" || built ? null : BADGE[action]
  const bodyAction = built && action === "working" ? "idle" : action
  return (
    <span ref={hostRef} className={`${BOT_FACE} ${className}`} aria-hidden="true">
      <span className={`${BOT_FACE_BODY} ${botFaceMotion(bodyAction)}`}>
        {one ? (
          <img className={BOT_FACE_LAYER} src={one} alt="" />
        ) : (
          <>
            <img className={BOT_FACE_LAYER} src={botPart(look?.hair ? "base-under" : "base")} alt="" />
            <BuiltFaceEyes action={action} gaze={gaze} />
            {look?.hair && (
              <span className={BOT_FACE_HAIR}>
                <span
                  className={BOT_FACE_LAYER}
                  style={{
                    backgroundColor: look.color ?? "#5a3a30",
                    maskImage: `url(${botPart(`hair-${look.hair}`)})`,
                    maskSize: "contain",
                    WebkitMaskImage: `url(${botPart(`hair-${look.hair}`)})`,
                    WebkitMaskSize: "contain",
                  }}
                />
                <img className={BOT_FACE_SHADE} src={botPart(`hair-${look.hair}`)} alt="" />
              </span>
            )}
            {look?.acc?.map((acc) => (
              <img key={acc} className={BOT_FACE_LAYER} src={botPart(`acc-${acc}`)} alt="" />
            ))}
          </>
        )}
      </span>
      {built && action === "working" && <BuiltFaceWorking />}
      {built && action === "waiting" && <BuiltFaceWaiting />}
      {built && action === "done" && <BuiltFaceDone />}
      {Badge && (
        <span className={`${BOT_FACE_BADGE} ${botFaceBadge(action)}`}>
          <Badge className={BOT_FACE_ICON} stroke={3} />
        </span>
      )}
    </span>
  )
}
