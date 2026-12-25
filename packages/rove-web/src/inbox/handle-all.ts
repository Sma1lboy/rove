import { useEffect, useRef, useState } from "react"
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
const episodeOf = (card: Card): string => `${card.key}@${card.at}`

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

export function useHandleAll(model: AppModel) {
  const gone = useStore(handled)
  const latest = useRef(model)
  latest.current = model
  const [held] = useState(() => heldCommit<Card>(UNDO_MS, (cards) => void commit(latest.current, cards)))
  useEffect(() => {
    const onHide = () => document.hidden && held.settle()
    document.addEventListener("visibilitychange", onHide)
    window.addEventListener("pagehide", held.settle)
    return () => {
      document.removeEventListener("visibilitychange", onHide)
      window.removeEventListener("pagehide", held.settle)
      held.settle()
    }
  }, [held])
  const handleAll = (cards: readonly Card[]) => {
    held.hold(cards)
    hide(cards)
    const undo = { label: t("inbox.phone.undo"), run: () => held.holding() === cards && giveBack(held.drop()) }
    toast(t("inbox.phone.ackedAll", { count: cards.length }), "success", undo, UNDO_MS, ABOUT)
  }
  return { isGone: (card: Card) => gone.has(episodeOf(card)), handleAll }
}
