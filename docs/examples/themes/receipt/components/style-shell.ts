/** Palette extras, the top bar and the rail. The root's `color-scheme` follows the mode, so `light-dark()` picks the half. */
export const SHELL_CSS = `
:root[data-tp-pack$="receipt"] {
  --rc-pane: var(--surface);
  --rc-surface: light-dark(#fbf8f1, #1e1a15);
  --rc-ink-strong: light-dark(#120f0c, #faf5ea);
  --rc-subtle: light-dark(#8c8170, #7f7567);
  --rc-line-faint: color-mix(in srgb, var(--line) 55%, transparent);
  --rc-receipt: light-dark(#fffdf8, #221d17);
  --rc-well: light-dark(#e5ded0, #110e0b);
  --rc-green: light-dark(#257a4b, #8ac982);
  --rc-red: light-dark(#c43b2b, #ec6f66);
  --rc-amber: light-dark(#b37408, #f2c44d);
  --rc-amber-bg: light-dark(#f6d56e, #f2c44d);
  --rc-amber-ink: light-dark(#1e1a15, #16130f);
  --rc-purple: light-dark(#6f56c9, #a996f8);
  --rc-blue: light-dark(#24609e, #6eb4f7);
  --rc-idle: light-dark(#766c5d, #8f8576);
  --rc-term-bg: light-dark(#faf7f0, #13100d);
  --rc-bezel: light-dark(#ece5d8, #1b1712);
  --rc-term-ink: light-dark(#221d17, #ece6d9);
  --rc-term-muted: light-dark(#786e5f, #8a8072);
  --rc-cmd: light-dark(#24609e, #6eb4f7);
  --rc-add: light-dark(#217346, #8ac982);
  --rc-add-bg: light-dark(rgb(33 115 70 / 9%), rgb(138 201 130 / 11%));
  --rc-rem: light-dark(#bf3426, #ec6f66);
  --rc-rem-bg: light-dark(rgb(191 52 38 / 9%), rgb(236 111 102 / 11%));
  --rc-warn: light-dark(#a66905, #f2c44d);
  --rc-housing: light-dark(#dad2c2, #262019);
  --rc-slit: light-dark(#231e19, #090705);
  --rc-sheen: light-dark(rgb(255 255 255 / 62%), rgb(255 240 210 / 8%));
  --rc-shadow: light-dark(rgb(46 36 22 / 14%), rgb(0 0 0 / 52%));
  --rc-shadow-2: light-dark(rgb(46 36 22 / 9%), rgb(0 0 0 / 35%));
  --rc-mono: "SF Mono", "JetBrains Mono", "IBM Plex Mono", Menlo, Monaco, Consolas, ui-monospace, monospace;
  --rc-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Segoe UI", system-ui, sans-serif;
}
.rc-root, .rc-root * { box-sizing: border-box; }
:where(.rc-root button, .rc-root input) { font: inherit; color: inherit; background: none; border: none; outline: none; margin: 0; }
:where(.rc-root button) { cursor: pointer; }
:where(.rc-root fieldset) { margin: 0; padding: 0; border: 0; min-inline-size: 0; }
.rc-root :focus-visible { outline: 1px solid var(--line-active); outline-offset: 1px; }
.rc-tnum { font-variant-numeric: tabular-nums; }

/* engine glyph */
.rc-eng { width: 14px; height: 20px; flex: none; display: grid; place-items: center; }
.rc-eng svg { width: 12px; height: 12px; display: block; }

/* top bar */
.rc-top { height: 46px; flex: none; display: flex; align-items: center; gap: 12px; padding: 0 14px; background: var(--rc-pane); border-bottom: 1px solid var(--line); font: 13px/1.45 var(--rc-sans); color: var(--ink); min-width: 0; }
.rc-fold { width: 24px; height: 24px; border-radius: 6px; display: grid; place-items: center; color: var(--muted); flex: none; }
.rc-fold:hover { background: var(--inset); color: var(--ink); }
.rc-brand { display: flex; align-items: center; gap: 8px; flex: none; }
.rc-brand-mark { width: 24px; height: 24px; border-radius: 6px; background: var(--ink); color: var(--rc-pane); display: grid; place-items: center; font: 700 12px var(--rc-mono); }
.rc-brand-name { font: 800 14px var(--rc-mono); letter-spacing: .12em; color: var(--rc-ink-strong); }
.rc-brand-tag { font: 600 10px var(--rc-mono); letter-spacing: .06em; padding: 2px 6px; border-radius: 4px; background: var(--inset); color: var(--muted); border: 1px solid var(--line); white-space: nowrap; }
.rc-pills { display: flex; align-items: center; gap: 5px; margin-left: 6px; flex: none; }
.rc-pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: 5px; font: 600 11px var(--rc-mono); color: var(--muted); border: 1px solid transparent; transition: background .15s, border-color .15s; white-space: nowrap; }
.rc-pill:hover { background: var(--inset); color: var(--ink); }
.rc-pill[aria-pressed="true"] { background: var(--rc-surface); color: var(--rc-ink-strong); border-color: var(--line-active); }
.rc-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.rc-dot.run { background: var(--rc-green); box-shadow: 0 0 0 2px color-mix(in srgb, var(--rc-green) 24%, transparent); }
.rc-dot.wait { background: var(--rc-amber); }
.rc-dot.err { background: var(--rc-red); }
.rc-dot.merged { background: var(--rc-purple); }
.rc-ticker { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 4px 10px; border-radius: 6px; background: var(--inset); border: 1px solid var(--rc-line-faint); font: 500 11px var(--rc-mono); color: var(--muted); overflow: hidden; }
.rc-ticker-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--rc-green); flex: none; }
.rc-ticker-dot.on { animation: rc-pulse 1.8s ease-in-out infinite; }
.rc-ticker-dot.fail { background: var(--rc-red); }
.rc-ticker-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-ticker-text b { color: var(--ink); font-weight: 600; }
.rc-controls { display: flex; align-items: center; gap: 8px; flex: none; margin-left: auto; }
.rc-ctrl { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: 6px; font: 600 11px var(--rc-mono); color: var(--ink); background: var(--rc-surface); border: 1px solid var(--line); white-space: nowrap; }
.rc-ctrl:hover { border-color: var(--line-active); background: var(--inset); }
.rc-ctrl:active { transform: translateY(1px); }
.rc-switch { display: inline-flex; align-items: center; padding: 2px; border-radius: 7px; background: var(--inset); border: 1px solid var(--line); gap: 2px; }
.rc-switch button { height: 24px; padding: 0 9px; border-radius: 5px; font: 600 11px var(--rc-mono); color: var(--muted); display: inline-flex; align-items: center; gap: 5px; transition: background .18s, color .18s; white-space: nowrap; }
.rc-switch button[aria-pressed="true"] { background: var(--rc-surface); color: var(--rc-ink-strong); box-shadow: 0 1px 2px rgb(0 0 0 / 12%); }
@media (max-width: 1180px) { .rc-ticker { display: none; } .rc-controls { margin-left: auto; } }

/* rail header */
.rc-rail-top { padding: 10px 10px 8px; display: flex; flex-direction: column; gap: 8px; border-bottom: 1px solid var(--rc-line-faint); font: 13px/1.45 var(--rc-sans); }
.rc-new { width: 100%; height: 32px; border-radius: 7px; display: flex; align-items: center; justify-content: space-between; padding: 0 11px; font: 600 12px var(--rc-mono); color: var(--ink); background: var(--rc-surface); border: 1px dashed var(--line-active); }
.rc-new:hover { background: var(--inset); }
.rc-new .rc-kbd { font-size: 10px; color: var(--rc-subtle); padding: 1px 5px; border-radius: 4px; background: var(--inset); border: 1px solid var(--rc-line-faint); }
.rc-search { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 9px; border-radius: 6px; background: var(--inset); border: 1px solid var(--rc-line-faint); font: 500 11.5px var(--rc-mono); color: var(--muted); }
.rc-search input { flex: 1; min-width: 0; font: 500 11.5px var(--rc-sans); color: var(--ink); }
.rc-search input::placeholder { color: var(--rc-subtle); }
.rc-pages { display: flex; flex-wrap: wrap; gap: 2px 10px; padding: 0 2px; font: 500 10.5px var(--rc-mono); color: var(--rc-subtle); }
.rc-pages button:hover, .rc-pages button[aria-current="page"] { color: var(--ink); }
.rc-pages button[aria-current="page"] { text-decoration: underline dotted; text-underline-offset: 3px; }

/* group header */
.rc-ws { width: 100%; display: flex; align-items: center; gap: 6px; padding: 10px 4px 5px 4px; font: 700 10.5px var(--rc-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--rc-subtle); min-width: 0; }
.rc-ws > button:first-child > span:nth-child(2) { white-space: nowrap; flex: none; }
.rc-ws > button:first-child { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1; text-align: left; letter-spacing: inherit; text-transform: inherit; }
.rc-ws:hover { color: var(--ink); }
.rc-ws-chev { display: inline-block; font-size: 9px; transition: transform .18s ease; }
.rc-ws-chev.is-closed { transform: rotate(-90deg); }
.rc-ws-path { font-weight: 500; letter-spacing: 0; text-transform: none; color: var(--rc-subtle); opacity: .75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rc-ws-count { margin-left: auto; font-size: 10px; color: var(--muted); padding: 0 5px; border-radius: 4px; background: var(--inset); flex: none; }
.rc-ws-add { width: 18px; height: 18px; border-radius: 4px; display: grid; place-items: center; color: var(--muted); opacity: 0; flex: none; }
.rc-ws:hover .rc-ws-add, .rc-ws-add:focus-visible { opacity: 1; }
.rc-ws-add:hover { background: var(--inset); color: var(--ink); }

/* session row: a receipt line item */
.rc-row { all: unset; box-sizing: border-box; display: block; width: 100%; cursor: pointer; border-bottom: 1px dashed var(--line); transition: background .16s ease; font: 13px/1.45 var(--rc-sans); color: var(--ink); }
.rc-row:hover { background: color-mix(in srgb, var(--ink) 4%, transparent); }
.rc-row[aria-current="true"] { background: color-mix(in srgb, var(--ink) 6%, transparent); box-shadow: inset 2px 0 0 var(--rc-ink-strong); }
.rc-row:focus-visible { outline: 1px solid var(--line-active); outline-offset: -1px; }
.rc-row-main { display: flex; align-items: center; gap: 8px; padding: 5.5px 9px; min-width: 0; }
.rc-row-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.rc-row-title { font: 500 12.5px/1.3 var(--rc-sans); color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-row[aria-current="true"] .rc-row-title { font-weight: 650; color: var(--rc-ink-strong); }
.rc-row-sub { font: 500 10.5px var(--rc-mono); color: var(--rc-subtle); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 14px; }
.rc-chip { font: 600 9.5px var(--rc-mono); letter-spacing: .04em; display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; flex: none; }
.rc-ask { font: 700 9px var(--rc-mono); padding: 1px 4px; border-radius: 3px; background: var(--rc-amber-bg); color: var(--rc-amber-ink); white-space: nowrap; flex: none; }
.rc-chip i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.rc-chip.run { color: var(--rc-green); }
.rc-chip.run i { animation: rc-pulse 1.3s ease-in-out infinite; }
.rc-chip.wait { color: var(--rc-amber-ink); }
.rc-chip.wait i { background: var(--rc-amber); }
.rc-chip.err { color: var(--rc-red); }
.rc-chip.merged { color: var(--rc-purple); }
.rc-chip.idle { color: var(--rc-idle); }
.rc-stub { display: flex; flex-direction: column; gap: 5px; padding: 0 9px 6px 31px; font: 500 10.5px var(--rc-mono); color: var(--muted); }
.rc-stub-metrics { display: flex; flex-wrap: wrap; }
.rc-stub-cell { display: flex; gap: 4px; }
.rc-stub-cell small { font-size: 10px; color: var(--rc-subtle); }
.rc-stub-cell b { font-size: 10.5px; font-weight: 600; color: var(--rc-ink-strong); }
.rc-stub-cell + .rc-stub-cell::before { content: "·"; margin: 0 6px; color: var(--rc-subtle); }
.rc-stub-foot { display: flex; justify-content: space-between; gap: 8px; font-size: 10px; color: var(--rc-subtle); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* rail foot */
.rc-rail-foot { flex: none; padding: 8px 12px; border-top: 1px dashed var(--line-active); background: var(--rc-surface); display: flex; align-items: center; justify-content: space-between; gap: 8px; font: 600 11px var(--rc-mono); color: var(--muted); }
.rc-rail-foot b { color: var(--rc-ink-strong); }
.rc-rail-foot button:hover { color: var(--ink); }

@keyframes rc-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .28; } }
@keyframes rc-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
`
