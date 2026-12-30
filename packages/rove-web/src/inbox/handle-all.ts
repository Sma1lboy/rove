import { useMemo } from "react"
import type { AttentionRow, TasksPayload } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import { dismissToastsAbout, toast } from "../ui.ts"
import { heldCommit } from "./held-commit.ts"
import type { Card } from "./inbox-data.ts"
import { sendEpisode } from "./inbox-open.ts"

const UNDO_MS = 5000
const ABOUT = "inbox.handleAll"

const handled = createStore<ReadonlySet<string>>(new Set())
const episodeOfRow = (row: AttentionRow): string =>
  `${row.episodeKey ?? row.gateId ?? row.deliveryId ?? row.automationId ?? `${row.taskId}:${row.tabId}`}@${row.at}`
const episodeOf = (card: Card): string => (card.attention ? episodeOfRow(card.attention) : card.key)

export function useStillWaiting(payload: TasksPayload | null): TasksPayload | null {
  const gone = useStore(handled)
  return useMemo(
    () =>
      payload && gone.size > 0
        ? { ...payload, attention: payload.attention.filter((row) => !gone.has(episodeOfRow(row))) }
        : payload,
    [payload, gone],
  )
}

function hide(cards: readonly Card[]): void {
  handled.set(new Set([...handled.get(), ...cards.map(episodeOf)]))
}

function giveBack(cards: readonly Card[]): void {
  const back = new Set(cards.map(episodeOf))
  handled.set(new Set([...handled.get()].filter((episode) => !back.has(episode))))
}

async function commit(model: AppModel, cards: readonly Card[]): Promise<void> {
  dismissToastsAbout(ABOUT)
  const sent = await Promise.allSettled(
    cards.map((card) =>
      card.attention ? sendEpisode(model, card.attention, "handle", `handle:${episodeOf(card)}`) : undefined,
    ),
  )
  const failed = cards.filter((_, at) => sent[at]?.status === "rejected")
  if (failed.length === 0) return
  giveBack(failed)
  toast(t("inbox.phone.ackFailed", { count: failed.length }), "error")
}

let current: AppModel | null = null
const held = heldCommit<Card>(UNDO_MS, (cards) => current && void commit(current, cards))
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => document.hidden && held.settle())
  window.addEventListener("pagehide", held.settle)
}

export function useHandleAll(model: AppModel) {
  const gone = useStore(handled)
  current = model
  const handleAll = (cards: readonly Card[]) => {
    held.hold(cards)
    hide(cards)
    const undo = { label: t("inbox.phone.undo"), run: () => held.holding() === cards && giveBack(held.drop()) }
    toast(t("inbox.phone.ackedAll", { count: cards.length }), "success", undo, UNDO_MS, ABOUT)
  }
  return { isGone: (card: Card) => gone.has(episodeOf(card)), handleAll }
}
