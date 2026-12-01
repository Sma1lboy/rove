export const CSS_TABLE = `
/* Felt table */
.mj-arena {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 10px 12px;
  border-radius: 12px;
  border: 4px solid var(--mj-felt-rim);
  background: radial-gradient(ellipse at 50% 44%, var(--mj-felt-hi) 0%, var(--mj-felt) 78%);
  box-shadow:
    inset 0 0 0 1px rgba(217, 178, 95, 0.28),
    inset 0 10px 28px rgba(0, 0, 0, 0.28),
    0 1px 0 var(--mj-felt-rim-hi);
  color: var(--mj-felt-ink);
  overflow-y: auto;
  overflow-x: hidden;
}

/* Seat badges */
.mj-seat-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px 3px 4px;
  border-radius: 999px;
  background: rgba(10, 22, 16, 0.46);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: var(--mj-felt-ink);
  font-size: 11px;
  max-width: 100%;
  min-width: 0;
  transition: border-color .2s, box-shadow .2s;
}
.mj-seat-badge.is-compact {
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px 5px;
  border-radius: 8px;
  width: 58px;
}
.mj-seat-badge.is-active {
  border-color: var(--mj-gold);
  box-shadow: 0 0 0 1px rgba(217, 178, 95, 0.42);
}
.mj-seat-head { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.mj-wind {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 20px;
  height: 18px;
  padding: 0 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  font-size: 10.5px;
  font-weight: 700;
  color: var(--mj-felt-ink);
  flex: none;
  white-space: nowrap;
}
.mj-wind.is-dealer { background: var(--mj-gold); color: #1a150b; }
.mj-dealer-dot { font-size: 9px; font-weight: 800; opacity: .85; }
.mj-eng-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
.mj-seat-name {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 550;
}
.mj-seat-badge.is-compact .mj-seat-name { font-size: 10px; text-align: center; }
.mj-seat-wins {
  font-size: 10px;
  color: var(--mj-felt-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}

/* Top opponent */
.mj-seat-top { flex: none; display: flex; flex-direction: column; align-items: center; gap: 6px; }
.mj-opp-rack { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 6px; }
.mj-opp-tiles-h { display: flex; align-items: center; gap: 2px; }

/* Middle band */
.mj-mid {
  flex: 1;
  min-height: 186px;
  display: grid;
  grid-template-columns: 66px minmax(0, 1fr) 66px;
  gap: 6px;
  align-items: stretch;
}
.mj-seat-side { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-width: 0; }
.mj-seat-side .mj-tile-meld { width: 18px; height: 25px; }
.mj-side-stack { display: flex; flex-direction: column; align-items: center; gap: 5px; }
.mj-opp-tiles-v { display: flex; flex-direction: column; gap: 2px; }

/* Center discard pond & compass */
.mj-pond {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
  padding: 7px;
  border-radius: 8px;
  background:
    radial-gradient(circle at 50% 50%, rgba(217, 178, 95, 0.05) 0%, transparent 64%),
    rgba(7, 20, 14, 0.34);
  border: 1px solid rgba(217, 178, 95, 0.16);
  box-shadow: inset 0 0 0 3px rgba(0, 0, 0, 0.12);
  min-width: 0;
}
.mj-pond-mid {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 78px minmax(0, 1fr);
  gap: 5px;
  align-items: center;
  min-width: 0;
}
.mj-discards { display: flex; flex-wrap: wrap; gap: 2px; align-content: flex-start; min-height: 28px; min-width: 0; }
.mj-discards-top { justify-content: center; }
.mj-discards-bottom { justify-content: center; align-content: flex-end; }
.mj-discards-left { justify-content: flex-end; align-content: center; }
.mj-discards-right { justify-content: flex-start; align-content: center; }

.mj-compass {
  width: 78px;
  height: 64px;
  border-radius: 8px;
  background: rgba(8, 18, 13, 0.72);
  border: 1px solid rgba(217, 178, 95, 0.35);
  display: grid;
  grid-template-columns: 18px 1fr 18px;
  grid-template-rows: 16px 1fr 16px;
  align-items: center;
  justify-items: center;
  padding: 2px;
  box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.45);
}
.mj-cw { font-size: 9.5px; font-weight: 600; color: var(--mj-felt-muted); opacity: .55; line-height: 1; }
.mj-cw.is-on { color: var(--mj-gold); opacity: 1; text-shadow: 0 0 8px rgba(217, 178, 95, 0.55); }
.mj-cw-n { grid-column: 2; grid-row: 1; }
.mj-cw-w { grid-column: 1; grid-row: 2; }
.mj-cw-e { grid-column: 3; grid-row: 2; }
.mj-cw-s { grid-column: 2; grid-row: 3; }
.mj-compass-wall {
  grid-column: 2;
  grid-row: 2;
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--mj-felt-ink);
  line-height: 1;
}

/* Melds */
.mj-melds { display: flex; flex-wrap: wrap; gap: 5px; justify-content: center; }
.mj-meld-group { display: inline-flex; gap: 1px; padding: 2px; border-radius: 4px; background: rgba(0, 0, 0, 0.24); }

/* Human seat & hand */
.mj-seat-bottom { flex: none; display: flex; flex-direction: column; gap: 7px; }
.mj-human-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.mj-hand { display: flex; align-items: flex-end; justify-content: center; gap: 2px; padding-top: 8px; min-height: 56px; }

/* Carved ivory tiles */
.mj-tile {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(180deg, #fffdf7 0%, var(--mj-tile-face) 78%, var(--mj-tile-edge) 100%);
  border: 1px solid #c9bc9f;
  border-bottom: 3px solid #b5a481;
  border-radius: 4px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.32);
  padding: 0;
  color: #1b221e;
  user-select: none;
  flex-shrink: 0;
}
.mj-tile-svg { width: 88%; height: 88%; display: block; overflow: visible; }
.mj-tile-idx {
  position: absolute;
  top: 1px;
  left: 2px;
  font-size: 7.5px;
  font-weight: 700;
  line-height: 1;
  color: #5b5548;
  pointer-events: none;
}

.mj-tile-hand {
  width: clamp(22px, 6.6%, 32px);
  height: 44px;
  border-radius: 5px;
  border-bottom-width: 4px;
  transition: transform .14s ease, box-shadow .14s ease, border-color .14s ease;
}
button.mj-tile-hand:hover { transform: translateY(-5px); border-color: var(--mj-gold); }
.mj-tile-hand.is-selected {
  transform: translateY(-9px);
  border-color: var(--mj-gold);
  box-shadow: 0 6px 12px rgba(0, 0, 0, 0.45), 0 0 0 2px var(--mj-gold);
}
.mj-tile-hand.is-fresh { margin-left: 7px; }

.mj-tile-claim { width: 28px; height: 38px; border-radius: 4px; }
.mj-tile-meld { width: 21px; height: 29px; border-bottom-width: 2px; }
.mj-tile-meld .mj-tile-idx { font-size: 6.5px; }
.mj-tile-discard { width: 20px; height: 27px; border-bottom-width: 2px; }
.mj-tile.is-hl { border-color: var(--mj-gold); box-shadow: 0 0 0 1.5px var(--mj-gold), 0 2px 5px rgba(0, 0, 0, 0.4); }

/* Face-down jade tile backs */
.mj-back {
  display: inline-block;
  border-radius: 3px;
  background: linear-gradient(160deg, var(--mj-tile-back-hi) 0%, var(--mj-tile-back) 100%);
  border: 1px solid rgba(255, 255, 255, 0.24);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);
  flex: none;
}
.mj-back-h { width: 15px; height: 21px; border-bottom: 2px solid #13472f; }
.mj-back-v { width: 19px; height: 9px; border-right: 2px solid #13472f; }
`
