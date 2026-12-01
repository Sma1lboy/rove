import {
  type Claim,
  type GameState,
  HUMAN_SEAT,
  type SeatIndex,
  TILE_KIND_COUNT,
  type Tile,
  countKinds,
  resolveBestClaim,
  tileRank,
} from "./mahjong-rules.ts"

/** Exact standard shanten (4 sets + 1 pair): -1 = win, 0 = ready (tenpai), 1 = one away. */
export function calculateShanten(counts: readonly number[], openMelds: number): number {
  const setsNeeded = 4 - openMelds
  const work = [...counts]
  let best = 2 * setsNeeded

  const evalScore = (sets: number, partials: number, hasPair: number) => {
    const cappedPartials = Math.min(partials, setsNeeded - sets)
    const shanten = 2 * setsNeeded - 2 * sets - cappedPartials - hasPair
    if (shanten < best) best = shanten
  }

  const scanPartials = (idx: number, sets: number, partials: number, hasPair: number) => {
    if (sets + partials >= setsNeeded) {
      evalScore(sets, partials, hasPair)
      return
    }
    let i = idx
    while (i < TILE_KIND_COUNT && work[i] === 0) i++
    if (i >= TILE_KIND_COUNT) {
      evalScore(sets, partials, hasPair)
      return
    }

    if (work[i] >= 2) {
      work[i] -= 2
      scanPartials(i, sets, partials + 1, hasPair)
      work[i] += 2
    }
    if (i < 27 && i % 9 <= 7 && work[i + 1] > 0) {
      work[i]--
      work[i + 1]--
      scanPartials(i, sets, partials + 1, hasPair)
      work[i]++
      work[i + 1]++
    }
    if (i < 27 && i % 9 <= 6 && work[i + 2] > 0) {
      work[i]--
      work[i + 2]--
      scanPartials(i, sets, partials + 1, hasPair)
      work[i]++
      work[i + 2]++
    }
    scanPartials(i + 1, sets, partials, hasPair)
  }

  const scanSets = (idx: number, sets: number, hasPair: number) => {
    if (best <= -1) return
    let i = idx
    while (i < TILE_KIND_COUNT && work[i] === 0) i++
    if (i >= TILE_KIND_COUNT) {
      if (setsNeeded - sets - hasPair < best) scanPartials(0, sets, 0, hasPair)
      return
    }

    if (work[i] >= 3) {
      work[i] -= 3
      scanSets(i, sets + 1, hasPair)
      work[i] += 3
    }
    if (i < 27 && i % 9 <= 6 && work[i + 1] > 0 && work[i + 2] > 0) {
      work[i]--
      work[i + 1]--
      work[i + 2]--
      scanSets(i, sets + 1, hasPair)
      work[i]++
      work[i + 1]++
      work[i + 2]++
    }
    scanSets(i + 1, sets, hasPair)
  }

  // Try without a dedicated pair, and with every available pair.
  scanSets(0, 0, 0)
  for (let p = 0; p < TILE_KIND_COUNT; p++) {
    if (work[p] < 2) continue
    work[p] -= 2
    scanSets(0, 0, 1)
    work[p] += 2
  }
  return best
}

function visibleCounts(state: GameState, seat: SeatIndex): number[] {
  const seen = new Array<number>(TILE_KIND_COUNT).fill(0)
  for (const t of state.seats[seat].hand) seen[t.kind]++
  for (const s of state.seats) {
    for (const d of s.discards) seen[d.kind]++
    for (const m of s.melds) {
      for (const t of m.tiles) seen[t.kind]++
    }
  }
  return seen
}

/** Number of unseen tiles that reduce shanten from `currentShanten`. */
function acceptanceCount(counts: number[], openMelds: number, currentShanten: number, seen: readonly number[]): number {
  let ukeire = 0
  for (let k = 0; k < TILE_KIND_COUNT; k++) {
    const left = 4 - seen[k]
    if (left <= 0) continue
    counts[k]++
    if (calculateShanten(counts, openMelds) < currentShanten) ukeire += left
    counts[k]--
  }
  return ukeire
}

/** Prefer keeping middle suited tiles (3..7) over terminals and honors on ties. */
function keepValue(kind: number): number {
  if (kind >= 27) return 1
  const rank = tileRank(kind)
  return 5 - Math.abs(rank - 5)
}

function bestDiscardScore(
  counts: number[],
  openMelds: number,
  seen: readonly number[],
): { shanten: number; ukeire: number; discardKind: number } {
  let bestShanten = 99
  let bestUkeire = -1
  let bestKeep = 99
  let bestKind = 0

  for (let k = 0; k < TILE_KIND_COUNT; k++) {
    if (counts[k] === 0) continue
    counts[k]--
    const shanten = calculateShanten(counts, openMelds)
    const ukeire = shanten <= bestShanten ? acceptanceCount(counts, openMelds, shanten, seen) : -1
    const keep = keepValue(k)
    counts[k]++

    if (
      shanten < bestShanten ||
      (shanten === bestShanten && ukeire > bestUkeire) ||
      (shanten === bestShanten && ukeire === bestUkeire && keep < bestKeep)
    ) {
      bestShanten = shanten
      bestUkeire = ukeire
      bestKeep = keep
      bestKind = k
    }
  }
  return { shanten: bestShanten, ukeire: bestUkeire, discardKind: bestKind }
}

/** Legal discard chosen by minimum shanten, then maximum tile acceptance. */
export function chooseBotDiscard(state: GameState, seat: SeatIndex): Tile {
  const seatState = state.seats[seat]
  const counts = countKinds(seatState.hand)
  const seen = visibleCounts(state, seat)
  const { discardKind } = bestDiscardScore(counts, seatState.melds.length, seen)
  return seatState.hand.find((t) => t.kind === discardKind) ?? seatState.hand[seatState.hand.length - 1]
}

/** Decide whether a bot seat wants to take one of its legal claims. */
export function chooseBotClaim(state: GameState, seat: SeatIndex, legalClaims: readonly Claim[]): Claim | null {
  const mine = legalClaims.filter((c) => c.seat === seat)
  if (mine.length === 0) return null

  const win = mine.find((c) => c.kind === "win")
  if (win) return win

  const seatState = state.seats[seat]
  const baseCounts = countKinds(seatState.hand)
  const baseShanten = calculateShanten(baseCounts, seatState.melds.length)
  const seen = visibleCounts(state, seat)

  let bestClaim: Claim | null = null
  let bestShanten = baseShanten
  let bestUkeire = -1

  for (const claim of mine) {
    if (claim.kind === "win") continue
    const used = new Set<number>(claim.useIds)
    const remaining = seatState.hand.filter((t) => !used.has(t.id))
    const nextCounts = countKinds(remaining)
    const score = bestDiscardScore(nextCounts, seatState.melds.length + 1, seen)
    // Only claim when it strictly improves shanten (closer to winning).
    if (score.shanten < bestShanten || (bestClaim && score.shanten === bestShanten && score.ukeire > bestUkeire)) {
      bestShanten = score.shanten
      bestUkeire = score.ukeire
      bestClaim = claim
    }
  }
  return bestClaim
}

/** Collect every bot's chosen claim, plus whether the human has any claim that can still win priority. */
export function evaluatePendingClaims(state: GameState): {
  readonly bestBotClaim: Claim | null
  readonly humanClaims: readonly Claim[]
} {
  if (state.phase !== "claim" || !state.pendingClaim) return { bestBotClaim: null, humanClaims: [] }
  const { discarder, claims } = state.pendingClaim
  const botChosen: Claim[] = []
  for (const seat of [1, 2, 3] as const) {
    const choice = chooseBotClaim(state, seat, claims)
    if (choice) botChosen.push(choice)
  }
  const bestBotClaim = resolveBestClaim(botChosen, discarder)
  const rawHuman = claims.filter((c) => c.seat === HUMAN_SEAT)
  const humanClaims = bestBotClaim
    ? rawHuman.filter((hc) => resolveBestClaim([hc, bestBotClaim], discarder) === hc)
    : rawHuman
  return { bestBotClaim, humanClaims }
}
