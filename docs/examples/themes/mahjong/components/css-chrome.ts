export const CSS_CHROME = `
.mj-root {
  --mj-bg: var(--paper, #151c17);
  --mj-ink: var(--ink, #ede9df);
  --mj-muted: var(--muted, #a7aa9e);
  --mj-hair: var(--border, #2b3a30);
  --mj-gold: #d9b25f;
  --mj-gold-deep: #8c6620;
  --mj-felt: #143626;
  --mj-felt-hi: #1d4a35;
  --mj-felt-rim: #35251a;
  --mj-felt-rim-hi: #4b3525;
  --mj-felt-ink: #f3efe4;
  --mj-felt-muted: #c2d6ca;
  --mj-tile-face: #faf5e8;
  --mj-tile-edge: #dfd4ba;
  --mj-tile-back: #1f6b48;
  --mj-tile-back-hi: #2a835a;
  flex: 1;
  min-height: 0;
  min-width: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--mj-bg);
  color: var(--mj-ink);
  font: 12.5px/1.4 -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif;
}

.mj-root[data-mj-mode="light"] {
  --mj-felt: #1e4f38;
  --mj-felt-hi: #276347;
  --mj-felt-rim: #5d3f2a;
  --mj-felt-rim-hi: #765137;
}

.mj-root button { font: inherit; cursor: pointer; }

/* Tab bar */
.mj-tabs {
  height: 44px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 16px;
  border-bottom: 1px solid var(--mj-hair);
  position: relative;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.mj-tabs::-webkit-scrollbar { display: none; }
.mj-tab {
  height: 100%;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: none;
  border: 0;
  padding: 0 2px;
  font-size: 12px;
  font-weight: 450;
  color: var(--mj-muted);
  white-space: nowrap;
  flex-shrink: 0;
  transition: color .18s;
}
.mj-tab:hover { color: var(--mj-ink); }
.mj-tab[aria-selected="true"] { color: var(--mj-ink); font-weight: 600; }
.mj-tab-pip {
  width: 8px;
  height: 10px;
  border-radius: 2px;
  background: var(--mj-tile-face);
  border: 1px solid var(--mj-gold-deep);
  box-shadow: inset 0 -2px 0 var(--mj-tile-back);
  flex: none;
}
.mj-underline {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 2px;
  background: var(--accent, var(--mj-gold));
  transition: transform .18s ease, width .18s ease;
}

.mj-rove { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.mj-rove > * { flex: 1; min-height: 0; }
.mj-body { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }

/* Stage header */
.mj-stage { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; padding: 10px 12px 8px; gap: 8px; }
.mj-topbar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mj-meta { display: flex; align-items: center; gap: 10px; min-width: 0; }
.mj-pill {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--mj-hair);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .03em;
  color: var(--mj-ink);
  white-space: nowrap;
}
.mj-wall-stat { font-size: 11.5px; color: var(--mj-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.mj-wall-stat strong { color: var(--mj-ink); font-weight: 650; }

/* Action & claim dock */
.mj-dock { flex: none; min-height: 36px; display: flex; flex-direction: column; justify-content: center; }
.mj-status-bar,
.mj-claim-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 10px;
  border-radius: 8px;
  background: rgba(8, 22, 15, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.11);
}
.mj-claim-bar { border-color: rgba(217, 178, 95, 0.65); background: rgba(12, 28, 19, 0.82); }
.mj-claim-info { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
.mj-dock-text {
  font-size: 11.5px;
  color: var(--mj-felt-ink);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mj-dock-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; flex-shrink: 0; }

.mj-result-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 8px;
  background: rgba(12, 26, 18, 0.88);
  border: 1px solid var(--mj-gold);
}
.mj-result-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mj-result-title {
  font-size: 12px;
  font-weight: 650;
  color: var(--mj-gold);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mj-winner-hand { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.mj-winner-closed { display: flex; flex-wrap: wrap; gap: 2px; }

/* Buttons */
.mj-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid transparent;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
  flex-shrink: 0;
  transition: transform .12s, filter .12s, border-color .15s;
}
.mj-btn:hover { filter: brightness(1.08); }
.mj-btn:active { transform: translateY(1px); }
.mj-btn-ghost { background: transparent; border-color: var(--mj-hair); color: var(--mj-ink); }
.mj-btn-gold { background: var(--mj-gold); color: #19140a; }
.mj-btn-jade { background: #2f8558; color: #f7f4eb; border-color: rgba(255, 255, 255, 0.16); }
.mj-btn-win { background: #c23b32; color: #faf6ec; border-color: #f0b849; }
.mj-btn-pass { background: rgba(255, 255, 255, 0.12); color: var(--mj-felt-ink); border-color: rgba(255, 255, 255, 0.18); }

/* Panel footer (live Rove activity or concise rules) */
.mj-footer {
  flex: none;
  height: 30px;
  padding: 0 14px;
  border-top: 1px solid var(--mj-hair);
  display: flex;
  align-items: center;
  min-width: 0;
}
.mj-live {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  width: 100%;
  background: none;
  border: 0;
  padding: 0;
  text-align: left;
  color: var(--mj-muted);
}
.mj-live:hover .mj-live-text { color: var(--mj-ink); }
.mj-live-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
.mj-live-text,
.mj-rules-line {
  font-size: 11px;
  color: var(--mj-muted);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`
