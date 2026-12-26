import { type BotGroup, GROUP_LIMIT } from "@sma1lboy/rove-core/bots/group.ts"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { everyVisible } from "../lib/every-visible.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { beforeLayer, layerDepth } from "../shell/back/layers.ts"
import { openPage } from "../shell/layout.ts"
import { createStore, useStore } from "../store.ts"
import { botGroupFocus, botGroupFrom } from "../ui.ts"
import { isBot } from "./bots.ts"

export const canGroup = (task: TaskRow) => isBot(task) && !task.machine && !task.deleting && !task.archived

export const freshGroups = new Set<string>()
export const goneGroups = new Set<string>()
const groupsCue = createStore(0)
export const groupsChanged = () => groupsCue.set(groupsCue.get() + 1)

export function useGroups(model: AppModel) {
  const [poll, setPoll] = useState<number>()
  const read = useRemembered<{ groups: BotGroup[] }>(model, "bots.groups", undefined, {
    cue: useStore(groupsCue),
    poll,
  })
  const busy = read.value?.groups.some((group) => group.busy) ?? false
  useEffect(() => setPoll(busy ? 1200 : undefined), [busy])
  return read
}

export const IDLE_PEEK_MS = 3000

export function followGroup(busy: { waiting: boolean; writing: boolean }, read: () => void, all: () => void) {
  if (busy.waiting) return everyVisible(busy.writing ? 350 : 900, read)
  const stop = everyVisible(IDLE_PEEK_MS, read)
  window.addEventListener("focus", all)
  return () => {
    stop()
    window.removeEventListener("focus", all)
  }
}

export function openGroup(id: string, from: "rail" | "list" = "rail") {
  openPage("bots")
  if (layerDepth() >= 1) beforeLayer()
  botGroupFrom.set(from)
  botGroupFocus.set(id)
}

export const botRef = (task: TaskRow) => ({ taskId: task.id, id: task.repo.split(/[\\/]/).pop() ?? "" })

export function groupChoices(groups: readonly BotGroup[], taskId: string) {
  const joined: BotGroup[] = []
  const open: BotGroup[] = []
  for (const group of groups) {
    if (group.members.some((m) => m.taskId === taskId)) joined.push(group)
    else if (group.members.length < GROUP_LIMIT) open.push(group)
  }
  return { joined, open }
}
