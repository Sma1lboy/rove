import { describe, expect, test } from "bun:test"
import { chooseBotClaim, chooseBotDiscard } from "../../../docs/examples/themes/mahjong/components/mahjong-bot.ts"
import {
  type Claim,
  type SeatState,
  TOTAL_TILES,
  type Tile,
  applyClaim,
  applyDiscard,
  applyPassAllClaims,
  applySelfWin,
  collectAllClaims,
  dealHand,
  isWinningHand,
  legalClaimsForSeat,
  resolveBestClaim,
} from "../../../docs/examples/themes/mahjong/components/mahjong-rules.ts"
import { deriveTableSeats } from "../../../docs/examples/themes/mahjong/components/mahjong-seats.ts"

function tiles(kinds: readonly number[]): Tile[] {
  const seen = new Map<number, number>()
  return kinds.map((kind) => {
    const copy = seen.get(kind) ?? 0
    seen.set(kind, copy + 1)
    return { id: kind * 4 + copy, kind }
  })
}

function seededRng(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    return s / 0x80000000
  }
}

describe("mahjong rules", () => {
  test("win detection accepts 4 sets + 1 pair and rejects one-away or seven distinct pairs", () => {
    const closedWin = tiles([0, 1, 2, 12, 13, 14, 24, 25, 26, 27, 27, 27, 31, 31])
    expect(isWinningHand(closedWin, 0)).toBe(true)

    const openWin = tiles([0, 1, 2, 12, 13, 14, 27, 27, 27, 31, 31])
    expect(isWinningHand(openWin, 1)).toBe(true)

    const oneAway = tiles([0, 1, 2, 12, 13, 14, 24, 25, 22, 27, 27, 27, 31, 31])
    expect(isWinningHand(oneAway, 0)).toBe(false)

    const sevenPairs = tiles([0, 0, 2, 2, 4, 4, 9, 9, 13, 13, 27, 27, 31, 31])
    expect(isWinningHand(sevenPairs, 0)).toBe(false)
  })

  test("claim priority ranks win > pong > chow, restricts chow to next seat, and breaks win ties by turn order", () => {
    const discarded: Tile = { id: 12, kind: 3 }
    const seat0: SeatState = { hand: [], melds: [], discards: [] }
    const seat1: SeatState = { hand: tiles([1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 28, 29, 30]), melds: [], discards: [] }
    const seat2: SeatState = { hand: tiles([1, 2, 3, 3, 9, 10, 11, 18, 19, 20, 27, 28, 29]), melds: [], discards: [] }
    const seat3: SeatState = { hand: tiles([1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 31, 31]), melds: [], discards: [] }

    const seat2Claims = legalClaimsForSeat(seat2, 2, 0, discarded)
    expect(seat2Claims.map((c) => c.kind)).toEqual(["pong"])

    const all = collectAllClaims([seat0, seat1, seat2, seat3], 0, discarded)
    expect(resolveBestClaim(all, 0)?.kind).toBe("win")
    expect(resolveBestClaim(all, 0)?.seat).toBe(3)

    const withoutWin = all.filter((c) => c.kind !== "win")
    expect(resolveBestClaim(withoutWin, 0)?.kind).toBe("pong")
    expect(resolveBestClaim(withoutWin, 0)?.seat).toBe(2)

    const tiedWins: Claim[] = [
      { kind: "win", seat: 3, tile: discarded },
      { kind: "win", seat: 1, tile: discarded },
    ]
    expect(resolveBestClaim(tiedWins, 0)?.seat).toBe(1)
  })

  test("a full bot-played hand conserves all 136 tiles and finishes cleanly", () => {
    let state = dealHand({ dealer: 0, rng: seededRng(42) })
    let steps = 0
    while (state.phase !== "ended" && steps < 400) {
      steps++
      const count =
        state.wall.length +
        state.seats.reduce(
          (acc, s) => acc + s.hand.length + s.discards.length + s.melds.reduce((m, g) => m + g.tiles.length, 0),
          0,
        )
      expect(count).toBe(TOTAL_TILES)

      if (state.phase === "discard") {
        if (state.canSelfWin) {
          state = applySelfWin(state, state.turn)
        } else {
          const tile = chooseBotDiscard(state, state.turn)
          state = applyDiscard(state, state.turn, tile.id)
        }
      } else if (state.phase === "claim" && state.pendingClaim) {
        const chosen: Claim[] = []
        for (const seat of [0, 1, 2, 3] as const) {
          const pick = chooseBotClaim(state, seat, state.pendingClaim.claims)
          if (pick) chosen.push(pick)
        }
        const best = resolveBestClaim(chosen, state.pendingClaim.discarder)
        state = best ? applyClaim(state, best) : applyPassAllClaims(state)
      }
    }
    expect(state.phase).toBe("ended")
    expect(state.result).not.toBeNull()
  })

  test("seat derivation uses distinct local engines and never invents names", () => {
    const one = deriveTableSeats([{ engineId: "claude", engineName: "Claude", engineColor: "#d97757" }], [])
    expect(one[0].isHuman).toBe(true)
    expect(one.slice(1).map((s) => s.engine?.name)).toEqual(["Claude", "Claude", "Claude"])

    const none = deriveTableSeats([], [])
    expect(none.slice(1).map((s) => s.engine)).toEqual([null, null, null])
  })
})
