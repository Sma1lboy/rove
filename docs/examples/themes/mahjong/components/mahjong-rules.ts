export type SeatIndex = 0 | 1 | 2 | 3
export type WindIndex = 0 | 1 | 2 | 3
export type Suit = "wan" | "tong" | "tiao" | "wind" | "dragon"

/** Tile kinds 0..33: 0-8 wan, 9-17 tong, 18-26 tiao, 27-30 E/S/W/N, 31-33 R/G/W dragons. */
export type TileKind = number

export interface Tile {
  readonly id: number
  readonly kind: TileKind
}

export interface Meld {
  readonly kind: "pong" | "chow"
  readonly tiles: readonly Tile[]
  readonly from: SeatIndex
  readonly claimedId: number
}

export interface SeatState {
  readonly hand: readonly Tile[]
  readonly melds: readonly Meld[]
  readonly discards: readonly Tile[]
}

export type Claim =
  | { readonly kind: "win"; readonly seat: SeatIndex; readonly tile: Tile }
  | { readonly kind: "pong"; readonly seat: SeatIndex; readonly tile: Tile; readonly useIds: readonly [number, number] }
  | {
      readonly kind: "chow"
      readonly seat: SeatIndex
      readonly tile: Tile
      readonly useIds: readonly [number, number]
      readonly meldKinds: readonly [TileKind, TileKind, TileKind]
    }

export interface PendingClaim {
  readonly discarder: SeatIndex
  readonly tile: Tile
  readonly claims: readonly Claim[]
}

export type HandResult =
  | {
      readonly kind: "win"
      readonly winner: SeatIndex
      readonly by: "self" | "discard"
      readonly from: SeatIndex
      readonly winningTile: Tile
    }
  | { readonly kind: "draw" }

export interface LastAction {
  readonly seat: SeatIndex
  readonly kind: "draw" | "discard" | "pong" | "chow" | "win" | "draw-end"
  readonly tile?: Tile
}

export interface GameState {
  readonly handNumber: number
  readonly dealer: SeatIndex
  readonly wins: readonly [number, number, number, number]
  readonly wall: readonly Tile[]
  readonly seats: readonly [SeatState, SeatState, SeatState, SeatState]
  readonly turn: SeatIndex
  readonly phase: "discard" | "claim" | "ended"
  readonly drawnTileId: number | null
  readonly canSelfWin: boolean
  readonly lastDiscard: { readonly seat: SeatIndex; readonly tile: Tile } | null
  readonly pendingClaim: PendingClaim | null
  readonly result: HandResult | null
  readonly lastAction: LastAction | null
}

export const TILE_KIND_COUNT = 34
export const TOTAL_TILES = 136
export const HUMAN_SEAT: SeatIndex = 0

export function tileSuit(kind: TileKind): Suit {
  if (kind < 9) return "wan"
  if (kind < 18) return "tong"
  if (kind < 27) return "tiao"
  if (kind < 31) return "wind"
  return "dragon"
}

export function tileRank(kind: TileKind): number {
  if (kind < 27) return (kind % 9) + 1
  if (kind < 31) return kind - 27
  return kind - 31
}

export function seatWind(seat: SeatIndex, dealer: SeatIndex): WindIndex {
  return ((seat - dealer + 4) % 4) as WindIndex
}

export function nextSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 1) % 4) as SeatIndex
}

export function sortTiles(tiles: readonly Tile[]): Tile[] {
  return [...tiles].sort((a, b) => a.kind - b.kind || a.id - b.id)
}

export function countKinds(tiles: readonly Tile[]): number[] {
  const counts = new Array<number>(TILE_KIND_COUNT).fill(0)
  for (const tile of tiles) counts[tile.kind]++
  return counts
}

export function createDeck(rng: () => number = Math.random): Tile[] {
  const deck: Tile[] = []
  for (let kind = 0; kind < TILE_KIND_COUNT; kind++) {
    for (let copy = 0; copy < 4; copy++) deck.push({ id: kind * 4 + copy, kind })
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = deck[i]
    deck[i] = deck[j]
    deck[j] = tmp
  }
  return deck
}

function canFormSets(counts: number[], remaining: number, start: number): boolean {
  if (remaining === 0) return true
  let i = start
  while (i < TILE_KIND_COUNT && counts[i] === 0) i++
  if (i >= TILE_KIND_COUNT) return false

  if (counts[i] >= 3) {
    counts[i] -= 3
    if (canFormSets(counts, remaining - 1, i)) {
      counts[i] += 3
      return true
    }
    counts[i] += 3
  }

  if (i < 27 && i % 9 <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i]--
    counts[i + 1]--
    counts[i + 2]--
    if (canFormSets(counts, remaining - 1, i)) {
      counts[i]++
      counts[i + 1]++
      counts[i + 2]++
      return true
    }
    counts[i]++
    counts[i + 1]++
    counts[i + 2]++
  }

  return false
}

/** Standard win: 4 sets (triplets or suited sequences) + 1 pair, including open melds. */
export function isWinningCounts(counts: readonly number[], openMelds: number): boolean {
  const setsNeeded = 4 - openMelds
  if (setsNeeded < 0) return false
  let total = 0
  for (let i = 0; i < TILE_KIND_COUNT; i++) total += counts[i]
  if (total !== setsNeeded * 3 + 2) return false

  const work = [...counts]
  for (let pair = 0; pair < TILE_KIND_COUNT; pair++) {
    if (work[pair] < 2) continue
    work[pair] -= 2
    if (canFormSets(work, setsNeeded, 0)) return true
    work[pair] += 2
  }
  return false
}

export function isWinningHand(hand: readonly Tile[], openMelds: number): boolean {
  return isWinningCounts(countKinds(hand), openMelds)
}

export function claimPriority(claim: Claim): number {
  if (claim.kind === "win") return 3
  if (claim.kind === "pong") return 2
  return 1
}

/** Negative if `a` beats `b`. Priority: win > pong > chow; tie broken counter-clockwise from discarder. */
export function compareClaims(a: Claim, b: Claim, discarder: SeatIndex): number {
  const diff = claimPriority(b) - claimPriority(a)
  if (diff !== 0) return diff
  const distA = (a.seat - discarder + 4) % 4
  const distB = (b.seat - discarder + 4) % 4
  return distA - distB
}

export function resolveBestClaim(claims: readonly Claim[], discarder: SeatIndex): Claim | null {
  if (claims.length === 0) return null
  return [...claims].sort((a, b) => compareClaims(a, b, discarder))[0]
}

export function legalClaimsForSeat(seatState: SeatState, seat: SeatIndex, discarder: SeatIndex, tile: Tile): Claim[] {
  if (seat === discarder) return []
  const claims: Claim[] = []
  const counts = countKinds(seatState.hand)
  counts[tile.kind]++
  if (isWinningCounts(counts, seatState.melds.length)) {
    claims.push({ kind: "win", seat, tile })
  }

  const same = seatState.hand.filter((t) => t.kind === tile.kind)
  if (same.length >= 2) {
    claims.push({ kind: "pong", seat, tile, useIds: [same[0].id, same[1].id] })
  }

  if (seat === nextSeat(discarder) && tile.kind < 27) {
    const rank = tile.kind % 9
    const offsets: readonly (readonly [number, number])[] = [
      [-2, -1],
      [-1, 1],
      [1, 2],
    ]
    for (const [d1, d2] of offsets) {
      if (rank + d1 < 0 || rank + d2 > 8) continue
      const k1 = tile.kind + d1
      const k2 = tile.kind + d2
      const t1 = seatState.hand.find((t) => t.kind === k1)
      const t2 = seatState.hand.find((t) => t.kind === k2)
      if (!t1 || !t2) continue
      const meldKinds = [tile.kind, k1, k2].sort((a, b) => a - b) as [TileKind, TileKind, TileKind]
      claims.push({ kind: "chow", seat, tile, useIds: [t1.id, t2.id], meldKinds })
    }
  }

  return claims
}

export function collectAllClaims(
  seats: readonly [SeatState, SeatState, SeatState, SeatState],
  discarder: SeatIndex,
  tile: Tile,
): Claim[] {
  const out: Claim[] = []
  for (let offset = 1; offset <= 3; offset++) {
    const seat = ((discarder + offset) % 4) as SeatIndex
    out.push(...legalClaimsForSeat(seats[seat], seat, discarder, tile))
  }
  return out
}

function replaceSeat(
  seats: readonly [SeatState, SeatState, SeatState, SeatState],
  index: SeatIndex,
  next: SeatState,
): [SeatState, SeatState, SeatState, SeatState] {
  const copy = [...seats] as [SeatState, SeatState, SeatState, SeatState]
  copy[index] = next
  return copy
}

function drawForSeat(state: GameState, seat: SeatIndex): GameState {
  if (state.wall.length === 0) {
    return {
      ...state,
      phase: "ended",
      turn: seat,
      drawnTileId: null,
      canSelfWin: false,
      pendingClaim: null,
      result: { kind: "draw" },
      lastAction: { seat, kind: "draw-end" },
    }
  }
  const drawn = state.wall[0]
  const wall = state.wall.slice(1)
  const prev = state.seats[seat]
  const hand = [...sortTiles(prev.hand), drawn]
  const seats = replaceSeat(state.seats, seat, { ...prev, hand })
  const canSelfWin = isWinningHand(hand, prev.melds.length)
  return {
    ...state,
    wall,
    seats,
    turn: seat,
    phase: "discard",
    drawnTileId: drawn.id,
    canSelfWin,
    pendingClaim: null,
    lastAction: { seat, kind: "draw", tile: drawn },
  }
}

export function dealHand(opts?: {
  readonly dealer?: SeatIndex
  readonly handNumber?: number
  readonly wins?: readonly [number, number, number, number]
  readonly rng?: () => number
}): GameState {
  const dealer: SeatIndex = opts?.dealer ?? 0
  const handNumber = opts?.handNumber ?? 1
  const wins: readonly [number, number, number, number] = opts?.wins ?? [0, 0, 0, 0]
  const deck = createDeck(opts?.rng)
  const hands: [Tile[], Tile[], Tile[], Tile[]] = [[], [], [], []]
  let cursor = 0
  for (let s = 0; s < 4; s++) {
    hands[s] = sortTiles(deck.slice(cursor, cursor + 13))
    cursor += 13
  }
  const seats: [SeatState, SeatState, SeatState, SeatState] = [
    { hand: hands[0], melds: [], discards: [] },
    { hand: hands[1], melds: [], discards: [] },
    { hand: hands[2], melds: [], discards: [] },
    { hand: hands[3], melds: [], discards: [] },
  ]
  const base: GameState = {
    handNumber,
    dealer,
    wins,
    wall: deck.slice(cursor),
    seats,
    turn: dealer,
    phase: "discard",
    drawnTileId: null,
    canSelfWin: false,
    lastDiscard: null,
    pendingClaim: null,
    result: null,
    lastAction: null,
  }
  return drawForSeat(base, dealer)
}

export function nextHand(prev: GameState, rng?: () => number): GameState {
  const dealerWon = prev.result?.kind === "win" && prev.result.winner === prev.dealer
  const dealer = dealerWon ? prev.dealer : nextSeat(prev.dealer)
  return dealHand({ dealer, handNumber: prev.handNumber + 1, wins: prev.wins, rng })
}

function addWin(wins: readonly [number, number, number, number], winner: SeatIndex): [number, number, number, number] {
  const copy = [...wins] as [number, number, number, number]
  copy[winner]++
  return copy
}

export function applySelfWin(state: GameState, seat: SeatIndex): GameState {
  if (state.phase !== "discard" || state.turn !== seat || !state.canSelfWin) return state
  const seatState = state.seats[seat]
  if (!isWinningHand(seatState.hand, seatState.melds.length)) return state
  const winningTile =
    seatState.hand.find((t) => t.id === state.drawnTileId) ?? seatState.hand[seatState.hand.length - 1]
  return {
    ...state,
    phase: "ended",
    wins: addWin(state.wins, seat),
    canSelfWin: false,
    pendingClaim: null,
    result: { kind: "win", winner: seat, by: "self", from: seat, winningTile },
    lastAction: { seat, kind: "win", tile: winningTile },
  }
}

export function applyDiscard(state: GameState, seat: SeatIndex, tileId: number): GameState {
  if (state.phase !== "discard" || state.turn !== seat) return state
  const prev = state.seats[seat]
  const idx = prev.hand.findIndex((t) => t.id === tileId)
  if (idx === -1) return state
  const tile = prev.hand[idx]
  const hand = sortTiles([...prev.hand.slice(0, idx), ...prev.hand.slice(idx + 1)])
  const discards = [...prev.discards, tile]
  const seats = replaceSeat(state.seats, seat, { ...prev, hand, discards })
  const claims = collectAllClaims(seats, seat, tile)
  const afterDiscard: GameState = {
    ...state,
    seats,
    drawnTileId: null,
    canSelfWin: false,
    lastDiscard: { seat, tile },
    lastAction: { seat, kind: "discard", tile },
  }
  if (claims.length === 0) return drawForSeat(afterDiscard, nextSeat(seat))
  return {
    ...afterDiscard,
    phase: "claim",
    pendingClaim: { discarder: seat, tile, claims },
  }
}

function claimMatches(a: Claim, b: Claim): boolean {
  if (a.kind !== b.kind || a.seat !== b.seat || a.tile.id !== b.tile.id) return false
  if (a.kind === "win" || b.kind === "win") return true
  return a.useIds[0] === b.useIds[0] && a.useIds[1] === b.useIds[1]
}

export function applyClaim(state: GameState, claim: Claim): GameState {
  if (state.phase !== "claim" || !state.pendingClaim) return state
  const legal = state.pendingClaim.claims.find((c) => claimMatches(c, claim))
  if (!legal) return state
  const { discarder, tile } = state.pendingClaim
  const dSeat = state.seats[discarder]
  const dDiscards = dSeat.discards.filter((t) => t.id !== tile.id)

  if (legal.kind === "win") {
    const winnerSeat = state.seats[legal.seat]
    let seats = replaceSeat(state.seats, discarder, { ...dSeat, discards: dDiscards })
    seats = replaceSeat(seats, legal.seat, { ...winnerSeat, hand: [...sortTiles(winnerSeat.hand), tile] })
    return {
      ...state,
      seats,
      phase: "ended",
      turn: legal.seat,
      wins: addWin(state.wins, legal.seat),
      drawnTileId: tile.id,
      canSelfWin: false,
      pendingClaim: null,
      result: { kind: "win", winner: legal.seat, by: "discard", from: discarder, winningTile: tile },
      lastAction: { seat: legal.seat, kind: "win", tile },
    }
  }

  const used = new Set<number>(legal.useIds)
  const claimer = state.seats[legal.seat]
  const taken = claimer.hand.filter((t) => used.has(t.id))
  const hand = sortTiles(claimer.hand.filter((t) => !used.has(t.id)))
  const meld: Meld = {
    kind: legal.kind,
    tiles: sortTiles([...taken, tile]),
    from: discarder,
    claimedId: tile.id,
  }
  let seats = replaceSeat(state.seats, discarder, { ...dSeat, discards: dDiscards })
  seats = replaceSeat(seats, legal.seat, { ...claimer, hand, melds: [...claimer.melds, meld] })
  return {
    ...state,
    seats,
    phase: "discard",
    turn: legal.seat,
    drawnTileId: null,
    canSelfWin: false,
    lastDiscard: null,
    pendingClaim: null,
    lastAction: { seat: legal.seat, kind: legal.kind, tile },
  }
}

export function applyPassAllClaims(state: GameState): GameState {
  if (state.phase !== "claim" || !state.pendingClaim) return state
  return drawForSeat({ ...state, pendingClaim: null }, nextSeat(state.pendingClaim.discarder))
}
