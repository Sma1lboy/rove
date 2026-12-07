import { IconCheck, IconDeviceLaptop, IconQuestionMark } from "@tabler/icons-react"
import type { TaskRow } from "rove-bridge/protocol"
import { type BotAction, type BotFace, botAvatar, botFaces, botPart } from "./bots.ts"
import { useSelector } from "./store.ts"
import {
  BOT_FACE,
  BOT_FACE_BADGE,
  BOT_FACE_BODY,
  BOT_FACE_HAIR,
  BOT_FACE_ICON,
  BOT_FACE_LAYER,
  BOT_FACE_SHADE,
  botFaceBadge,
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
  const one = face?.images.idle
  const look = face?.look
  if (!one && !look) return <img className={className} src={botAvatar(task, action)} alt="" />
  const Badge = action === "idle" ? null : BADGE[action]
  return (
    <span className={`${BOT_FACE} ${className}`} aria-hidden="true">
      <span className={`${BOT_FACE_BODY} ${botFaceMotion(action)}`}>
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
      {Badge && (
        <span className={`${BOT_FACE_BADGE} ${botFaceBadge(action)}`}>
          <Badge className={BOT_FACE_ICON} stroke={3} />
        </span>
      )}
    </span>
  )
}
