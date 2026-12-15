import type { GroupMember, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { type Act, working } from "./bot-group-messages.ts"
import { FaceStack } from "./bot-group-rows.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { openMenu } from "./rail-view.tsx"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Dots } from "./ui/dots.tsx"

const LABEL = { reading: "bots.actReading", next: "bots.actNext", replying: "bots.actReplying" } as const

export const actLabel = (act: Act, name: string) => t(LABEL[act], { name })

export function stopMember(model: AppModel, id: string, seq: number, member: GroupMember, done: () => void) {
  void model.client
    .request("bots.groupStop", { id, seq, member: member.taskId })
    .then(() => toast(t("bots.memberStopped", { name: member.name })))
    .catch(() => toast(t("bots.stopError"), "error"))
    .finally(done)
}

export function ActivityStrip(props: {
  model: AppModel
  id: string
  turn: GroupTurn | null
  task: (id: string) => TaskRow | undefined
  reload: () => void
}) {
  const { model, id, turn } = props
  const list = working(turn)
  const first = list[0]
  if (!turn || !first) return null
  const label =
    list.length === 1
      ? actLabel(first.act, first.member.name)
      : list.length === 2
        ? t("bots.actTwo", { a: first.member.name, b: list[1]?.member.name ?? "" })
        : t("bots.actMany", { a: first.member.name, count: list.length - 1 })
  return (
    <Button
      variant="row"
      aria-haspopup="menu"
      data-group-activity={list.length}
      className="mx-3 mb-1 flex h-7 max-w-[calc(100%-1.5rem)] cursor-pointer items-center gap-2 self-start rounded-full py-0.5 pr-2.5 pl-1 font-sans text-meta text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground motion-safe:animate-fade-in"
      onClick={(e) =>
        openMenu(e, [
          ...list.map((w) => ({
            label: `${t("bots.stopOne", { name: w.member.name })} · ${actLabel(w.act, w.member.name)}`,
            run: () => stopMember(model, id, turn.seq, w.member, props.reload),
          })),
          {
            label: t("bots.stopAll"),
            section: "all",
            danger: true,
            run: () =>
              void model.client
                .request("bots.groupStop", { id, seq: turn.seq })
                .catch(() => toast(t("bots.stopError"), "error"))
                .finally(props.reload),
          },
        ])
      }
    >
      <FaceStack members={list.map((w) => w.member)} task={props.task} size="size-5" />
      <span className="truncate">{label}</span>
      <Dots />
    </Button>
  )
}
