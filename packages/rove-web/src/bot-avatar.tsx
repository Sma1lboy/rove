import { IconCheck, IconDeviceLaptop, IconQuestionMark } from "@tabler/icons-react"
import type { TaskRow } from "rove-bridge/protocol"
import { type BotAction, type BotFace, botAvatar, botFaces, botPart, isRoveBot } from "./bots.ts"
import { useSelector } from "./store.ts"
import {
  BOT_FACE,
  BOT_FACE_BADGE,
  BOT_FACE_BODY,
  BOT_FACE_HAIR,
  BOT_FACE_HANDS,
  BOT_FACE_ICON,
  BOT_FACE_LAYER,
  BOT_FACE_SHADE,
  BOT_FACE_UNKNOWN,
  botFaceBadge,
  botFaceHand,
  botFaceMotion,
} from "./ui/bot.ts"

const BADGE = { working: IconDeviceLaptop, waiting: IconQuestionMark, done: IconCheck } as const

export function BotAvatar(props: {
  task: Pick<TaskRow, "repo"> & { id?: string }
  action?: BotAction
  className: string
  face?: BotFace
}) {
  const { task, className } = props
  const action = props.action ?? "idle"
  const kept = useSelector(botFaces, (faces) => (task.id ? faces[task.id] : undefined))
  const face = props.face ?? kept
  const own = face?.images[action]
  if (own) return <img className={className} src={own} alt="" />
  if (!face && task.id && !isRoveBot(task)) return <span className={`${BOT_FACE_UNKNOWN} ${className}`} />
  const one = face?.images.idle
  const look = face?.look
  if (!one && !look) return <img className={className} src={botAvatar(task, action)} alt="" />
  const typing = action === "working" && !one
  const Badge = action === "idle" || typing ? null : BADGE[action]
  return (
    <span className={`${BOT_FACE} ${className}`} aria-hidden="true">
      <span className={`${BOT_FACE_BODY} ${botFaceMotion(typing ? "idle" : action)}`}>
        {one ? (
          <img className={BOT_FACE_LAYER} src={one} alt="" />
        ) : (
          <>
            <img className={BOT_FACE_LAYER} src={botPart(look?.hair ? "base-under" : "base")} alt="" />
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
      {typing && (
        <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true" data-tp-part="bot-hands">
          {[66, 102].map((x, i) => (
            <rect
              key={x}
              className={botFaceHand(i === 1)}
              x={x}
              y={170}
              width={24}
              height={20}
              rx={9}
              fill="#fbede0"
              stroke="#5f504c"
              strokeWidth={2}
            />
          ))}
        </svg>
      )}
      {Badge && (
        <span className={`${BOT_FACE_BADGE} ${botFaceBadge(action)}`}>
          <Badge className={BOT_FACE_ICON} stroke={3} />
        </span>
      )}
    </span>
  )
}
