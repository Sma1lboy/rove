import { PlushBot } from "@meowsora/bloub/plush"
import { IconAlertTriangle, IconCheck, IconDeviceLaptop, IconQuestionMark, IconZzz } from "@tabler/icons-react"
import { type ReactNode, memo, useRef, useState, useSyncExternalStore } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { PLUSH_STATE, plushOf } from "./bots/bot-plush.ts"
import type { BotFace, BotLook, BotPose } from "./bots/bots.ts"
import { botFaces } from "./bots/face/face-cache.ts"
import { t } from "./i18n/index.ts"
import { useSelector } from "./store.ts"
import { reducedMotion } from "./ui.ts"
import {
  BOT_FACE_BADGE,
  BOT_FACE_BODY,
  BOT_FACE_ICON,
  BOT_FACE_LAYER,
  BOT_PAT,
  BOT_PAT_BODY,
  BOT_PAT_HEART,
  BOT_PLUSH,
  botFace,
  botFaceBadge,
  botFaceMotion,
} from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Icon } from "./ui/icon.tsx"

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
      {pats > 0 && <Icon name="heart-filled" key={pats} size="md" className={BOT_PAT_HEART} />}
    </Button>
  )
}

const BADGE = {
  working: IconDeviceLaptop,
  waiting: IconQuestionMark,
  done: IconCheck,
  failed: IconAlertTriangle,
  asleep: IconZzz,
} as const

const MARKED: ReadonlySet<BotPose> = new Set(["waiting", "failed"])
export const LIST_FPS = 24

function watchMotion(changed: () => void): () => void {
  const query = matchMedia("(prefers-reduced-motion: reduce)")
  query.addEventListener("change", changed)
  return () => query.removeEventListener("change", changed)
}
const noWatch = (): (() => void) => () => {}
const never = (): boolean => false

const PlushFace = memo(function PlushFace(props: {
  repo: string
  look: BotLook | undefined
  pose: BotPose
  lively: boolean
  still: boolean
}) {
  const { pose, lively } = props
  const plush = plushOf(props.repo, props.look)
  const reduced = useSyncExternalStore(typeof matchMedia === "function" ? watchMotion : noWatch, reducedMotion, never)
  return (
    <PlushBot
      className={BOT_PLUSH}
      character={plush.character}
      shape={plush.shape}
      color={plush.color}
      expression={plush.face}
      state={PLUSH_STATE[pose]}
      follow={lively && pose === "idle"}
      paused={!lively && pose !== "working"}
      fps={lively ? undefined : LIST_FPS}
      frozenAt={props.still || reduced ? 1 : undefined}
      transition={lively ? undefined : "cut"}
    />
  )
})

export function BotAvatar(props: {
  task: Pick<TaskRow, "repo"> & { id?: string }
  action?: BotPose
  className: string
  face?: BotFace
  followEyes?: boolean
  still?: boolean
  photoClass?: string
}) {
  const { task, className, followEyes = false, photoClass = "" } = props
  const pose = props.action ?? "idle"
  const kept = useSelector(botFaces, (faces) => (task.id ? faces[task.id] : undefined))
  const face = props.face ?? kept
  const action = pose === "failed" || pose === "asleep" ? "idle" : pose
  const own = face?.images[action]
  const one = face?.images.idle
  if (own && pose === action) return <img className={`${className} ${photoClass}`} src={own} alt="" />
  const Badge = pose !== "idle" && (one || MARKED.has(pose)) ? BADGE[pose] : null
  return (
    <span className={`${botFace(followEyes)} ${className}`} aria-hidden="true" data-bot-pose={pose}>
      {one ? (
        <span className={`${BOT_FACE_BODY} ${followEyes ? botFaceMotion(action) : ""}`}>
          <img className={`${BOT_FACE_LAYER} ${photoClass}`} src={one} alt="" />
        </span>
      ) : (
        <PlushFace repo={task.repo} look={face?.look} pose={pose} lively={followEyes} still={props.still ?? false} />
      )}
      {Badge && (
        <span className={`${BOT_FACE_BADGE} ${botFaceBadge(pose)}`}>
          <Badge className={BOT_FACE_ICON} stroke={3} />
        </span>
      )}
    </span>
  )
}
