import { useSyncExternalStore } from "react"
import { chooseBotDiscard, evaluatePendingClaims } from "./mahjong-bot.ts"
import {
  type Claim,
  type GameState,
  HUMAN_SEAT,
  applyClaim,
  applyDiscard,
  applyPassAllClaims,
  applySelfWin,
  dealHand,
  nextHand,
} from "./mahjong-rules.ts"

const STORAGE_KEY = "rove.theme.mahjong.v1"
const BOT_TURN_MS = 460
const BOT_CLAIM_MS = 380

export interface TableSnapshot {
  readonly game: GameState
  readonly selectedTileId: number | null
  readonly humanClaims: readonly Claim[]
  readonly pendingBotClaim: Claim | null
  readonly botBusy: boolean
}

function isStoredState(raw: unknown): raw is GameState {
  if (!raw || typeof raw !== "object") return false
  const g = raw as Partial<GameState>
  return (
    typeof g.handNumber === "number" &&
    typeof g.dealer === "number" &&
    Array.isArray(g.wins) &&
    g.wins.length === 4 &&
    Array.isArray(g.wall) &&
    Array.isArray(g.seats) &&
    g.seats.length === 4 &&
    (g.phase === "discard" || g.phase === "claim" || g.phase === "ended")
  )
}

function loadInitialGame(): GameState {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const parsed: unknown = JSON.parse(saved)
        if (isStoredState(parsed)) return parsed
      }
    }
  } catch {}
  return dealHand({ dealer: HUMAN_SEAT })
}

function persistGame(game: GameState): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(game))
  } catch {}
}

let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const fn of listeners) fn()
}

function clearTimer(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
}

function buildSnapshot(game: GameState, selectedTileId: number | null): TableSnapshot {
  if (game.phase === "claim") {
    const { bestBotClaim, humanClaims } = evaluatePendingClaims(game)
    return {
      game,
      selectedTileId: null,
      humanClaims,
      pendingBotClaim: bestBotClaim,
      botBusy: humanClaims.length === 0,
    }
  }
  const botBusy = game.phase === "discard" && game.turn !== HUMAN_SEAT
  const validSelected =
    game.phase === "discard" &&
    game.turn === HUMAN_SEAT &&
    selectedTileId !== null &&
    game.seats[HUMAN_SEAT].hand.some((t) => t.id === selectedTileId)
      ? selectedTileId
      : null
  return { game, selectedTileId: validSelected, humanClaims: [], pendingBotClaim: null, botBusy }
}

let snapshot: TableSnapshot = buildSnapshot(loadInitialGame(), null)

function commitGame(next: GameState, selectedTileId: number | null = null): void {
  clearTimer()
  let current = next
  // When a discard triggers claims that neither bots nor the human want, advance directly.
  if (current.phase === "claim") {
    const { bestBotClaim, humanClaims } = evaluatePendingClaims(current)
    if (humanClaims.length === 0 && !bestBotClaim) {
      current = applyPassAllClaims(current)
    }
  }
  persistGame(current)
  snapshot = buildSnapshot(current, selectedTileId)
  emit()
  scheduleBotIfNeeded()
}

function scheduleBotIfNeeded(): void {
  clearTimer()
  const { game, humanClaims, pendingBotClaim } = snapshot
  if (game.phase === "claim" && humanClaims.length === 0 && pendingBotClaim) {
    timer = setTimeout(() => {
      timer = null
      commitGame(applyClaim(snapshot.game, pendingBotClaim))
    }, BOT_CLAIM_MS)
    return
  }
  if (game.phase === "discard" && game.turn !== HUMAN_SEAT) {
    timer = setTimeout(() => {
      timer = null
      const g = snapshot.game
      if (g.phase !== "discard" || g.turn === HUMAN_SEAT) return
      if (g.canSelfWin) {
        commitGame(applySelfWin(g, g.turn))
        return
      }
      const tile = chooseBotDiscard(g, g.turn)
      commitGame(applyDiscard(g, g.turn, tile.id))
    }, BOT_TURN_MS)
  }
}

scheduleBotIfNeeded()

export function useMahjongStore(): TableSnapshot {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => snapshot,
  )
}

export function selectOrDiscardTile(tileId: number): void {
  const { game, selectedTileId } = snapshot
  if (game.phase !== "discard" || game.turn !== HUMAN_SEAT) return
  if (selectedTileId === tileId) {
    commitGame(applyDiscard(game, HUMAN_SEAT, tileId))
    return
  }
  snapshot = buildSnapshot(game, tileId)
  emit()
}

export function discardSelectedTile(): void {
  const { game, selectedTileId } = snapshot
  if (game.phase !== "discard" || game.turn !== HUMAN_SEAT || selectedTileId === null) return
  commitGame(applyDiscard(game, HUMAN_SEAT, selectedTileId))
}

export function declareHumanSelfWin(): void {
  const { game } = snapshot
  if (game.phase !== "discard" || game.turn !== HUMAN_SEAT || !game.canSelfWin) return
  commitGame(applySelfWin(game, HUMAN_SEAT))
}

export function takeHumanClaim(claim: Claim): void {
  const { game, humanClaims } = snapshot
  if (game.phase !== "claim" || !humanClaims.includes(claim)) return
  commitGame(applyClaim(game, claim))
}

export function passHumanClaim(): void {
  const { game, humanClaims, pendingBotClaim } = snapshot
  if (game.phase !== "claim" || humanClaims.length === 0) return
  if (pendingBotClaim) commitGame(applyClaim(game, pendingBotClaim))
  else commitGame(applyPassAllClaims(game))
}

export function dealNextHand(): void {
  const { game } = snapshot
  if (game.phase === "ended") {
    commitGame(nextHand(game))
    return
  }
  commitGame(dealHand({ dealer: HUMAN_SEAT, handNumber: game.handNumber + 1, wins: game.wins }))
}
