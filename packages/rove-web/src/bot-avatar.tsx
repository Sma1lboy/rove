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
  BuiltinLaptopMark,
} from "./bot-avatar-art.tsx"
import { type EyePairGaze, useEyeGaze } from "./bot-eye-gaze.ts"
import { BotHelmet, BotMittens } from "./bot-helmet.tsx"
import { Messenger, MessengerHands } from "./bot-messenger.tsx"
import {
  type BotAction,
  type BotFace,
  type BotLook,
  botAvatar,
  botBuiltinIndex,
  botFaces,
  botLaptop,
  botPart,
  isRoveBot,
  visibleLook,
} from "./bots.ts"
import { t } from "./i18n/index.ts"
import { useSelector } from "./store.ts"
import { reducedMotion } from "./ui.ts"
import {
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
  botFace,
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
  const look = face?.look && visibleLook(face.look)
  const generated = !own && !unknown && !one
  const messenger = generated && !look && isRoveBot(task)
  const builtin = generated && !look && !messenger
  const built = generated && Boolean(look)
  const helmet = built && look?.hair === "helmet"
  const trackBuiltin = followEyes && builtin && action === "idle" && !reducedMotion()
  const trackBuilt = followEyes && (built || messenger) && (action === "idle" || action === "working")
  const builtinIndex = botBuiltinIndex(task)
  const { hostRef, gaze } = useEyeGaze(
    trackBuiltin || trackBuilt,
    builtin ? BUILTIN_EYE_SPECS[builtinIndex] : BUILT_EYE_SPEC,
  )
  if (own) return <img className={className} src={own} alt="" />
  if (unknown) return <span className={`${BOT_FACE_UNKNOWN} ${className}`} />
  const still = action === "working" ? "workingStill" : action
  if (builtin && !followEyes && action !== "working")
    return <img className={className} src={botAvatar(task, still)} alt="" />
  const Badge = action !== "idle" && one ? BADGE[action] : null
  const motion = followEyes && !messenger && !(builtin && action === "working") ? botFaceMotion(action) : ""
  return (
    <span ref={hostRef} className={`${botFace(followEyes)} ${className}`} aria-hidden="true">
      <span className={`${BOT_FACE_BODY} ${motion}`}>
        {messenger ? (
          <Messenger action={action} gaze={gaze} />
        ) : builtin ? (
          <>
            <picture>
              {followEyes && action === "working" && (
                <source media="(prefers-reduced-motion: no-preference)" srcSet={botAvatar(task, "working")} />
              )}
              <img className={BOT_FACE_LAYER} src={botAvatar(task, still)} alt="" />
            </picture>
            {action === "working" && <BuiltinLaptopMark laptop={botLaptop(task)} />}
            {trackBuiltin && <BuiltinEyeOverlay index={builtinIndex} gaze={gaze} />}
          </>
        ) : one ? (
          <img className={BOT_FACE_LAYER} src={one} alt="" />
        ) : (
          <>
            {helmet ? (
              <BotHelmet action={action} gaze={gaze} color={look.color} />
            ) : (
              <HumanFace look={look} action={action} gaze={gaze} />
            )}
            {look?.acc?.map((acc) => (
              <img key={acc} className={BOT_FACE_LAYER} src={botPart(`acc-${acc}`)} alt="" />
            ))}
          </>
        )}
      </span>
      {messenger && <MessengerHands action={action} />}
      {helmet && <BotMittens action={action} />}
      {(built || messenger) && action === "working" && (
        <BuiltFaceWorking ticks={!helmet && !messenger} laptop={botLaptop(task)} />
      )}
      {(built || messenger) && action === "waiting" && <BuiltFaceWaiting messenger={messenger} />}
      {built && action === "done" && <BuiltFaceDone thumb={!helmet} />}
      {Badge && (
        <span className={`${BOT_FACE_BADGE} ${botFaceBadge(action)}`}>
          <Badge className={BOT_FACE_ICON} stroke={3} />
        </span>
      )}
    </span>
  )
}

function HumanFace({ look, action, gaze }: { look?: BotLook; action: BotAction; gaze: EyePairGaze }) {
  return (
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
    </>
  )
}
