import { type GroupMember, type GroupRun, type GroupTurn, groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import { openMenu, toast } from "../ui.ts"
import { typing } from "./bot-group-messages.ts"
import { FaceStack } from "./bot-group-rows.tsx"

export const stopping = createStore<ReadonlySet<string>>(new Set())
export const stopKey = (id: string, seq: number, member: string) => `${id}/${seq}/${member}`

const addStopping = (keys: readonly string[]) => stopping.set(new Set([...stopping.get(), ...keys]))
const dropStopping = (keys: readonly string[]) =>
  stopping.set(new Set([...stopping.get()].filter((key) => !keys.includes(key))))

export function stopMember(model: AppModel, id: string, seq: number, member: GroupMember, done: () => void) {
  const key = stopKey(id, seq, member.taskId)
  if (stopping.get().has(key)) return
  addStopping([key])
  void model.client
    // act-ok: 3 停止时活动条写正在停下
    .request("bots.groupStop", { id, seq, member: member.taskId })
    .then(() => toast(t("bots.memberStopped", { name: member.name })))
    .catch(() => toast(t("bots.stopError"), "error"))
    .finally(() => {
      dropStopping([key])
      done()
    })
}

export function ActivityStrip(props: {
  model: AppModel
  id: string
  turn: GroupTurn | null
  runs?: readonly GroupRun[]
  task: (id: string) => TaskRow | undefined
  reload: () => void
}) {
  const { model, id, turn } = props
  const list = typing(turn, props.runs)
  const keys = useStore(stopping)
  const [slow, setSlow] = useState(false)
  const seqOf = (member: GroupMember) =>
    props.runs?.find((r) => r.member.taskId === member.taskId)?.trigger ?? turn?.seq ?? 0
  const isStopping = (member: GroupMember) =>
    keys.has(stopKey(id, seqOf(member), member.taskId)) || (!!turn && keys.has(stopKey(id, turn.seq, member.taskId)))
  const stopped = list.filter(isStopping)
  const stoppingNow = stopped.length > 0
  useEffect(() => {
    if (!stoppingNow) {
      setSlow(false)
      return
    }
    const timer = setTimeout(() => setSlow(true), 300)
    return () => clearTimeout(timer)
  }, [stoppingNow])
  const first = list[0]
  if (!first) return null
  const stoppingAll = stoppingNow && list.length > 1 && stopped.length === list.length
  const label =
    slow && stoppingNow
      ? stoppingAll
        ? t("bots.stoppingAll")
        : t("bots.stoppingOne", { name: stopped[0]?.name ?? "" })
      : list.length === 1
        ? t("bots.actTyping", { name: first.name })
        : list.length === 2
          ? t("bots.actTwo", { a: first.name, b: list[1]?.name ?? "" })
          : t("bots.actMany", { a: first.name, count: list.length - 1 })
  const stopAll = (seq: number) => {
    const every = list.map((member) => stopKey(id, seq, member.taskId))
    if (every.every((key) => stopping.get().has(key))) return
    addStopping(every)
    void model.client
      // act-ok: 3 停止时活动条写正在停下
      .request("bots.groupStop", { id, seq })
      .catch(() => toast(t("bots.stopError"), "error"))
      .finally(() => {
        dropStopping(every)
        props.reload()
      })
  }
  return (
    <Button
      variant="row"
      aria-haspopup="menu"
      data-group-activity={list.length}
      className="mx-3 mb-1 flex h-7 min-w-0 max-w-full cursor-pointer items-center gap-2 self-start rounded-full py-0.5 pr-2 pl-1 font-sans text-meta text-muted-foreground transition-colors duration-120 hover:bg-accent hover:text-foreground motion-safe:animate-fade-in"
      onClick={(e) =>
        openMenu(e, [
          ...list
            .filter((member) => !isStopping(member))
            .map((member) => ({
              label: t("bots.stopOne", { name: member.name }),
              run: () => stopMember(model, id, seqOf(member), member, props.reload),
            })),
          ...(turn && groupBusy(turn) && !stoppingAll
            ? [
                {
                  label: t("bots.stopAll"),
                  section: "all",
                  danger: true,
                  run: () => stopAll(turn.seq),
                },
              ]
            : []),
        ])
      }
    >
      <FaceStack members={list} task={props.task} size="size-5" />
      <span className="truncate">{label}</span>
      <Dots />
    </Button>
  )
}
