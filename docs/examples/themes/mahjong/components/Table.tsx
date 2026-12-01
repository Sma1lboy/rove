import React from "react"
import { TileBack, TileFace } from "./Tile.tsx"
import { HUMAN_SEAT, type Meld, type SeatIndex, type Tile, seatWind } from "./mahjong-rules.ts"
import type { SeatPlayer } from "./mahjong-seats.ts"
import {
  dealNextHand,
  declareHumanSelfWin,
  discardSelectedTile,
  passHumanClaim,
  selectOrDiscardTile,
  takeHumanClaim,
  useMahjongStore,
} from "./mahjong-store.ts"
import { chowLabel, seatTitle, tileName, words } from "./words.ts"

interface SeatBadgeProps {
  readonly player: SeatPlayer
  readonly dealer: SeatIndex
  readonly wins: number
  readonly active: boolean
  readonly compact?: boolean
  readonly locale?: string
}

function SeatBadge({ player, dealer, wins, active, compact, locale }: SeatBadgeProps) {
  const w = words(locale)
  const wind = seatWind(player.seat, dealer)
  const isDealer = player.seat === dealer
  const name = player.isHuman ? w.you : (player.engine?.name ?? w.windFull[wind])
  return (
    <div
      className={`mj-seat-badge${active ? " is-active" : ""}${compact ? " is-compact" : ""}`}
      data-seat={player.seat}
    >
      <span className="mj-seat-head">
        <span className={`mj-wind${isDealer ? " is-dealer" : ""}`}>
          {w.windShort[wind]}
          {isDealer && <span className="mj-dealer-dot">{w.dealerMark}</span>}
        </span>
        {player.engine && (
          <span className="mj-eng-dot" style={{ background: player.engine.color ?? "var(--mj-gold)" }} />
        )}
      </span>
      <span className="mj-seat-name" title={name}>
        {name}
      </span>
      <span className="mj-seat-wins">{w.wins(wins)}</span>
    </div>
  )
}

function MeldRow({ melds, locale }: { readonly melds: readonly Meld[]; readonly locale?: string }) {
  if (melds.length === 0) return null
  return (
    <div className="mj-melds">
      {melds.map((meld) => (
        <div key={`${meld.kind}-${meld.claimedId}`} className="mj-meld-group">
          {meld.tiles.map((t) => (
            <TileFace key={t.id} kind={t.kind} size="meld" locale={locale} highlighted={t.id === meld.claimedId} />
          ))}
        </div>
      ))}
    </div>
  )
}

function DiscardTray({
  tiles,
  lastId,
  side,
  locale,
}: {
  readonly tiles: readonly Tile[]
  readonly lastId: number | null
  readonly side: "top" | "bottom" | "left" | "right"
  readonly locale?: string
}) {
  return (
    <div className={`mj-discards mj-discards-${side}`} data-discards={side}>
      {tiles.map((tile) => (
        <TileFace key={tile.id} kind={tile.kind} size="discard" locale={locale} highlighted={tile.id === lastId} />
      ))}
    </div>
  )
}

type Seats = readonly [SeatPlayer, SeatPlayer, SeatPlayer, SeatPlayer]
let locked: { hand: number; seats: Seats } | null = null

/** Who sits where is fixed for a hand: engine data that arrives or changes mid-hand waits for the next deal. */
function seatsForHand(hand: number, live: Seats): Seats {
  const named = (s: Seats) => s.some((p) => p.engine)
  if (!locked || locked.hand !== hand || (!named(locked.seats) && named(live))) locked = { hand, seats: live }
  return locked.seats
}

export default function Table({
  seats,
  locale,
}: {
  readonly seats: readonly [SeatPlayer, SeatPlayer, SeatPlayer, SeatPlayer]
  readonly locale?: string
}) {
  const snap = useMahjongStore()
  const { game, selectedTileId, humanClaims } = snap
  seats = seatsForHand(game.handNumber, seats)
  const w = words(locale)

  const nameOf = (seat: SeatIndex) => {
    const p = seats[seat]
    return seatTitle(seatWind(seat, game.dealer), p.isHuman, p.engine?.name, locale)
  }

  const lastDiscardId = game.lastDiscard?.tile.id ?? null
  const humanTurn = game.phase === "discard" && game.turn === HUMAN_SEAT
  const humanSeat = game.seats[HUMAN_SEAT]
  const selectedTile = selectedTileId !== null ? (humanSeat.hand.find((t) => t.id === selectedTileId) ?? null) : null
  const ended = game.phase === "ended"

  const winClaim = humanClaims.find((c) => c.kind === "win")
  const pongClaim = humanClaims.find((c) => c.kind === "pong")
  const chowClaims = humanClaims.filter((c) => c.kind === "chow")

  const statusText = (): string => {
    if (game.phase === "claim" && game.pendingClaim && humanClaims.length > 0) {
      return w.claimPrompt(nameOf(game.pendingClaim.discarder), tileName(game.pendingClaim.tile.kind, locale))
    }
    if (humanTurn) {
      if (selectedTile) return w.confirmHint(tileName(selectedTile.kind, locale))
      if (game.lastAction && game.lastAction.seat !== HUMAN_SEAT && game.lastAction.tile) {
        const who = nameOf(game.lastAction.seat)
        const what = tileName(game.lastAction.tile.kind, locale)
        if (game.lastAction.kind === "pong") return w.lastPong(who, what)
        if (game.lastAction.kind === "chow") return w.lastChow(who, what)
        if (game.lastAction.kind === "discard") return `${w.lastDiscard(who, what)} · ${w.yourTurn}`
      }
      return w.yourTurn
    }
    if (game.phase === "claim" && game.pendingClaim) {
      return w.claimPrompt(nameOf(game.pendingClaim.discarder), tileName(game.pendingClaim.tile.kind, locale))
    }
    return w.thinking(nameOf(game.turn))
  }

  const winnerSeat = game.result?.kind === "win" ? game.seats[game.result.winner] : null

  return (
    <div className="mj-stage" data-phase={game.phase} data-turn={game.turn}>
      <div className="mj-topbar">
        <div className="mj-meta">
          <span className="mj-pill">{w.handLabel(game.handNumber)}</span>
          <span className="mj-wall-stat" data-wall={game.wall.length}>
            {w.wall} <strong>{game.wall.length}</strong>
          </span>
        </div>
        <button type="button" className="mj-btn mj-btn-ghost" onClick={dealNextHand}>
          {w.newHand}
        </button>
      </div>

      <div className="mj-arena">
        {/* Top seat: across (seat 2) */}
        <div className="mj-seat-top">
          <SeatBadge
            player={seats[2]}
            dealer={game.dealer}
            wins={game.wins[2]}
            active={!ended && game.turn === 2}
            locale={locale}
          />
          <div className="mj-opp-rack">
            <div className="mj-opp-tiles-h">
              {ended
                ? game.seats[2].hand.map((t) => <TileFace key={t.id} kind={t.kind} size="meld" locale={locale} />)
                : game.seats[2].hand.map((t) => <TileBack key={t.id} orientation="h" />)}
            </div>
            <MeldRow melds={game.seats[2].melds} locale={locale} />
          </div>
        </div>

        {/* Middle band: Left seat (seat 3) | Pond + Compass | Right seat (seat 1) */}
        <div className="mj-mid">
          <div className="mj-seat-side">
            <SeatBadge
              player={seats[3]}
              dealer={game.dealer}
              wins={game.wins[3]}
              active={!ended && game.turn === 3}
              compact
              locale={locale}
            />
            <div className="mj-side-stack">
              <div className="mj-opp-tiles-v">
                {game.seats[3].hand.map((t) => (
                  <TileBack key={t.id} orientation="v" />
                ))}
              </div>
              <MeldRow melds={game.seats[3].melds} locale={locale} />
            </div>
          </div>

          <div className="mj-pond">
            <DiscardTray tiles={game.seats[2].discards} lastId={lastDiscardId} side="top" locale={locale} />
            <div className="mj-pond-mid">
              <DiscardTray tiles={game.seats[3].discards} lastId={lastDiscardId} side="left" locale={locale} />
              <div className="mj-compass" aria-label={`${w.wall} ${game.wall.length}`}>
                <span className={`mj-cw mj-cw-n${!ended && game.turn === 2 ? " is-on" : ""}`}>
                  {w.windShort[seatWind(2, game.dealer)]}
                </span>
                <span className={`mj-cw mj-cw-w${!ended && game.turn === 3 ? " is-on" : ""}`}>
                  {w.windShort[seatWind(3, game.dealer)]}
                </span>
                <span className="mj-compass-wall">{game.wall.length}</span>
                <span className={`mj-cw mj-cw-e${!ended && game.turn === 1 ? " is-on" : ""}`}>
                  {w.windShort[seatWind(1, game.dealer)]}
                </span>
                <span className={`mj-cw mj-cw-s${!ended && game.turn === 0 ? " is-on" : ""}`}>
                  {w.windShort[seatWind(0, game.dealer)]}
                </span>
              </div>
              <DiscardTray tiles={game.seats[1].discards} lastId={lastDiscardId} side="right" locale={locale} />
            </div>
            <DiscardTray tiles={game.seats[0].discards} lastId={lastDiscardId} side="bottom" locale={locale} />
          </div>

          <div className="mj-seat-side">
            <SeatBadge
              player={seats[1]}
              dealer={game.dealer}
              wins={game.wins[1]}
              active={!ended && game.turn === 1}
              compact
              locale={locale}
            />
            <div className="mj-side-stack">
              <div className="mj-opp-tiles-v">
                {game.seats[1].hand.map((t) => (
                  <TileBack key={t.id} orientation="v" />
                ))}
              </div>
              <MeldRow melds={game.seats[1].melds} locale={locale} />
            </div>
          </div>
        </div>

        {/* Action / claim / result dock */}
        <div className="mj-dock" data-claim-count={humanClaims.length}>
          {ended && game.result ? (
            <div className="mj-result-box">
              <div className="mj-result-head">
                <span className="mj-result-title">
                  {game.result.kind === "draw"
                    ? w.drawBanner
                    : game.result.by === "self"
                      ? w.selfWinBanner(nameOf(game.result.winner), tileName(game.result.winningTile.kind, locale))
                      : w.discardWinBanner(
                          nameOf(game.result.winner),
                          nameOf(game.result.from),
                          tileName(game.result.winningTile.kind, locale),
                        )}
                </span>
                <button type="button" className="mj-btn mj-btn-gold" onClick={dealNextHand}>
                  {w.nextHand}
                </button>
              </div>
              {winnerSeat && game.result.kind === "win" && (
                <div className="mj-winner-hand">
                  <MeldRow melds={winnerSeat.melds} locale={locale} />
                  <div className="mj-winner-closed">
                    {winnerSeat.hand.map((t) => (
                      <TileFace
                        key={t.id}
                        kind={t.kind}
                        size="meld"
                        locale={locale}
                        highlighted={t.id === game.result?.winningTile.id}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : game.phase === "claim" && humanClaims.length > 0 && game.pendingClaim ? (
            <div className="mj-claim-bar">
              <div className="mj-claim-info">
                <TileFace kind={game.pendingClaim.tile.kind} size="claim" locale={locale} highlighted />
                <span className="mj-dock-text">{statusText()}</span>
              </div>
              <div className="mj-dock-actions">
                {winClaim && (
                  <button
                    type="button"
                    className="mj-btn mj-btn-win"
                    data-claim="win"
                    onClick={() => takeHumanClaim(winClaim)}
                  >
                    {w.winBtn}
                  </button>
                )}
                {pongClaim && (
                  <button
                    type="button"
                    className="mj-btn mj-btn-gold"
                    data-claim="pong"
                    onClick={() => takeHumanClaim(pongClaim)}
                  >
                    {w.pongBtn}
                  </button>
                )}
                {chowClaims.map((claim) => (
                  <button
                    key={claim.meldKinds.join("-")}
                    type="button"
                    className="mj-btn mj-btn-jade"
                    data-claim="chow"
                    onClick={() => takeHumanClaim(claim)}
                  >
                    {w.chowBtn(chowLabel(claim.meldKinds, locale))}
                  </button>
                ))}
                <button type="button" className="mj-btn mj-btn-pass" data-claim="pass" onClick={passHumanClaim}>
                  {w.passBtn}
                </button>
              </div>
            </div>
          ) : (
            <div className="mj-status-bar">
              <span className="mj-dock-text">{statusText()}</span>
              <div className="mj-dock-actions">
                {humanTurn && game.canSelfWin && (
                  <button
                    type="button"
                    className="mj-btn mj-btn-win"
                    data-action="self-win"
                    onClick={declareHumanSelfWin}
                  >
                    {w.selfWinBtn}
                  </button>
                )}
                {humanTurn && selectedTile && (
                  <button
                    type="button"
                    className="mj-btn mj-btn-gold"
                    data-action="discard"
                    onClick={discardSelectedTile}
                  >
                    {w.discardBtn(tileName(selectedTile.kind, locale))}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom seat: human (seat 0) */}
        <div className="mj-seat-bottom">
          <div className="mj-human-head">
            <SeatBadge player={seats[0]} dealer={game.dealer} wins={game.wins[0]} active={humanTurn} locale={locale} />
            <MeldRow melds={humanSeat.melds} locale={locale} />
          </div>
          <div className="mj-hand" data-hand-count={humanSeat.hand.length}>
            {humanSeat.hand.map((tile, idx) => {
              const isFresh =
                game.drawnTileId === tile.id && idx === humanSeat.hand.length - 1 && humanSeat.hand.length > 1
              return (
                <TileFace
                  key={tile.id}
                  kind={tile.kind}
                  size="hand"
                  locale={locale}
                  selected={selectedTileId === tile.id}
                  fresh={isFresh}
                  interactive={humanTurn}
                  onClick={() => selectOrDiscardTile(tile.id)}
                />
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
