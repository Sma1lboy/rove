import { PlushBot } from "@meowsora/bloub/plush"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type ReactNode, memo, useEffect, useRef, useState, useSyncExternalStore } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { PLUSH_FIT, PLUSH_STATE, POSE_EYES, plushOf, plushPhase } from "./bots/bot-plush.ts"
import { type BotFace, type BotLook, type BotPose, napsAt } from "./bots/bots.ts"
import { botFaces } from "./bots/face/face-cache.ts"
import { t } from "./i18n/index.ts"
import { useSelector } from "./store.ts"
import { reducedMotion } from "./ui.ts"
import {
  BOT_FACE_BADGE,
  BOT_FACE_BODY,
  BOT_FACE_LAYER,
  BOT_PAT,
  BOT_PAT_BODY,
  BOT_PAT_HEART,
  BOT_PLUSH,
  BOT_PLUSH_BALL,
  botFace,
  botFaceBadge,
  botFaceMotion,
} from "./ui/chat/bot.ts"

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
  working: "device-laptop",
  waiting: "question-mark",
  done: "check",
  failed: "exclamation-mark",
  asleep: "zzz",
} as const

const MARKED: ReadonlySet<BotPose> = new Set(["waiting", "failed"])
export const LIST_FPS = 24
const APPLE_WEBKIT = globalThis.navigator?.vendor?.startsWith("Apple") ?? false
const BODY_CHANGE = APPLE_WEBKIT ? "flip" : "warp"

function watchMotion(changed: () => void): () => void {
  const query = matchMedia("(prefers-reduced-motion: reduce)")
  query.addEventListener("change", changed)
  return () => query.removeEventListener("change", changed)
}
const noWatch = (): (() => void) => () => {}

const REST_MS = 2000
let moving = false
let rest: ReturnType<typeof setTimeout> | undefined
const movers = new Set<() => void>()
function moved(event: PointerEvent): void {
  if (event.pointerType === "touch") return
  clearTimeout(rest)
  rest = setTimeout(() => {
    moving = false
    for (const tell of movers) tell()
  }, REST_MS)
  if (moving) return
  moving = true
  for (const tell of movers) tell()
}
function watchPointer(changed: () => void): () => void {
  if (!movers.size) addEventListener("pointermove", moved, { passive: true })
  movers.add(changed)
  return () => {
    movers.delete(changed)
    if (!movers.size) removeEventListener("pointermove", moved)
  }
}
const isMoving = (): boolean => moving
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
  const fit = plush.character ? undefined : PLUSH_FIT[plush.shape]
  const follow =
    useSyncExternalStore(lively ? watchPointer : noWatch, lively ? isMoving : never, never) && lively && pose === "idle"
  const reduced = useSyncExternalStore(typeof matchMedia === "function" ? watchMotion : noWatch, reducedMotion, never)
  return (
    <PlushBot
      className={pose === "done" ? `${BOT_PLUSH} ${BOT_PLUSH_BALL}` : BOT_PLUSH}
      style={fit && { scale: fit.scale, translate: `0 ${fit.y ?? 0}%` }}
      eyeScale={(fit?.eyes ?? 1) * (POSE_EYES[pose] ?? 1)}
      initialPhase={plushPhase(props.repo)}
      character={plush.character}
      shape={plush.shape}
      color={plush.color}
      expression={plush.face}
      state={PLUSH_STATE[pose]}
      follow={follow}
      fps={follow ? undefined : LIST_FPS}
      paused={pose === "idle" || pose === "asleep"}
      frozenAt={props.still || reduced ? 1 : undefined}
      transition={BODY_CHANGE}
    />
  )
})

function usePast(at: number | undefined): boolean {
  const [, look] = useState(0)
  useEffect(() => {
    const left = at === undefined ? 0 : at - Date.now()
    if (left <= 0) return
    const timer = setTimeout(() => look((n) => n + 1), left)
    return () => clearTimeout(timer)
  }, [at])
  return at !== undefined && Date.now() >= at
}

export function BotAvatar(props: {
  task: Pick<TaskRow, "repo"> & Partial<Pick<TaskRow, "id" | "rowStatus" | "createdAt">>
  action?: BotPose
  className: string
  face?: BotFace
  followEyes?: boolean
  still?: boolean
  photoClass?: string
}) {
  const { task, className, followEyes = false, photoClass = "" } = props
  const napping = usePast(props.action === "idle" ? napsAt(task) : undefined)
  const pose = napping ? "asleep" : (props.action ?? "idle")
  const kept = useSelector(botFaces, (faces) => (task.id ? faces[task.id] : undefined))
  const face = props.face ?? kept
  const action = pose === "failed" || pose === "asleep" ? "idle" : pose
  const own = face?.images[pose]
  const one = face?.images.idle
  if (own) return <img className={`${className} ${photoClass}`} src={own} alt="" />
  const badge = pose !== "idle" && (one || MARKED.has(pose)) ? BADGE[pose] : null
  return (
    <span className={`${botFace(followEyes)} ${className}`} aria-hidden="true" data-bot-pose={pose}>
      {one ? (
        <span className={`${BOT_FACE_BODY} ${followEyes ? botFaceMotion(action) : ""}`}>
          <img className={`${BOT_FACE_LAYER} ${photoClass}`} src={one} alt="" />
        </span>
      ) : (
        <PlushFace repo={task.repo} look={face?.look} pose={pose} lively={followEyes} still={props.still ?? false} />
      )}
      {badge && (
        <span className={`${BOT_FACE_BADGE} ${botFaceBadge(pose)}`}>
          <Icon name={badge} />
        </span>
      )}
    </span>
  )
}
