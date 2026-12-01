/** The right column: kanji tabs, the dry garden, three stat cells, the trace, and the frame around Rove's views. */
export const CSS_RIGHT = `
.zen-root.zen-panel { flex: 1; min-height: 0; min-width: 0; width: 100%; height: 100%; display: flex; flex-direction: column; background: var(--z-bg); color: var(--z-ink); font: 13px/1.5 var(--z-sans); }
.zen-rtabs { height: 54px; flex: none; display: flex; align-items: center; gap: 20px; padding: 0 26px; border-bottom: 1px solid var(--z-hair); position: relative; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.zen-rtabs::-webkit-scrollbar { display: none; }
.zen-root .zen-rtab { height: 100%; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 300; color: var(--z-ink3); white-space: nowrap; transition: color .25s; }
.zen-root .zen-rtab:hover { color: var(--z-ink); }
.zen-root .zen-rtab[aria-selected="true"] { color: var(--z-ink); font-weight: 600; }
.zen-kanji { font: 13.5px var(--z-serif); }
.zen-en { font: 10px var(--z-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--z-ink4); }
.zen-rtab[aria-selected="true"] .zen-en { color: var(--z-ink2); }
.zen-rtab-more .zen-en { letter-spacing: .04em; }
.zen-rtabs .zen-underline { bottom: 0; }
.zen-rpanel { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; scrollbar-width: none; }
.zen-rpanel::-webkit-scrollbar { display: none; }
.zen-rove { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.zen-rove > * { flex: 1; min-height: 0; }

/* the dry garden */
.zen-garden { position: relative; height: 324px; flex: none; border-bottom: 1px solid var(--z-hair); overflow: hidden; cursor: crosshair; }
.zen-garden canvas { width: 100%; height: 100%; display: block; }
.zen-gcap { z-index: 1; position: absolute; top: 13px; left: 26px; right: 26px; display: flex; justify-content: space-between; align-items: baseline; pointer-events: none; }
.zen-gcap-title { font: 12.5px var(--z-serif); color: var(--z-ink2); letter-spacing: .14em; }
.zen-gcap-stat { font: 10.5px var(--z-mono); color: var(--z-ink3); }
.zen-glegend { z-index: 1; position: absolute; bottom: 10px; left: 26px; right: 26px; display: flex; justify-content: space-between; gap: 12px; pointer-events: none; font-size: 10.5px; color: var(--z-ink3); white-space: nowrap; }
.zen-glegend span { overflow: hidden; text-overflow: ellipsis; }
.zen-glegend .zen-ghint { font-weight: 300; color: var(--z-ink4); flex: none; }

/* stat cells */
.zen-metrics { display: grid; grid-template-columns: repeat(3, 1fr); border-bottom: 1px solid var(--z-hair); flex: none; }
.zen-mcell { padding: 15px 18px 13px 26px; min-width: 0; }
.zen-mcell + .zen-mcell { border-left: 1px solid var(--z-hair); padding-left: 18px; }
.zen-mlabel { font-size: 10.5px; font-weight: 300; color: var(--z-ink3); letter-spacing: .08em; margin-bottom: 3px; }
.zen-mval { font: 400 24px/1.15 var(--z-serif); letter-spacing: -.01em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.zen-msub { font: 11px var(--z-mono); color: var(--z-ink3); margin-left: 3px; }
.zen-mval .zen-add, .zen-mval .zen-rem { font: 15px var(--z-mono); }
.zen-mval .zen-rem { margin-left: 5px; }
.zen-mval .zen-none { color: var(--z-ink3); font-size: 16px; }
.zen-ratio { height: 1.5px; display: flex; gap: 2px; background: var(--z-hair-soft); flex: none; }
.zen-ratio i { display: block; height: 100%; transition: width .5s var(--z-ease); }

/* trace */
.zen-trace-head { padding: 13px 26px 6px; display: flex; align-items: center; justify-content: space-between; flex: none; }
.zen-trace-title { font: 10px var(--z-mono); letter-spacing: .16em; text-transform: uppercase; color: var(--z-ink3); }
.zen-scope { display: flex; gap: 14px; font-size: 11px; }
.zen-root .zen-scope button { color: var(--z-ink4); font-weight: 300; transition: color .2s; }
.zen-root .zen-scope button[aria-pressed="true"] { color: var(--z-ink); font-weight: 500; border-bottom: 1px solid var(--z-ink); }
.zen-trace { padding: 4px 26px 14px; position: relative; flex: 1; }
.zen-titem { display: grid; grid-template-columns: 38px 14px minmax(0, 1fr); gap: 8px; padding: 6.5px 0; font-size: 11.5px; position: relative; animation: zen-in .4s var(--z-ease) both; }
.zen-ttime { font: 10.5px var(--z-mono); color: var(--z-ink4); padding-top: 1px; font-variant-numeric: tabular-nums; }
.zen-taxis { position: relative; display: flex; justify-content: center; }
.zen-taxis::before { content: ""; position: absolute; top: 0; bottom: -13px; width: 1px; background: var(--z-hair); }
.zen-titem:last-child .zen-taxis::before { display: none; }
.zen-tnode { width: 5px; height: 5px; border-radius: 50%; margin-top: 6px; position: relative; z-index: 2; }
.zen-tbody { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zen-tverb { font: 600 11px var(--z-mono); margin-right: 6px; }
.zen-tdetail { color: var(--z-ink2); font-weight: 300; }
.zen-root.zen-rfoot { padding: 0 26px; color: var(--z-ink4); }
.zen-rfoot span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`
