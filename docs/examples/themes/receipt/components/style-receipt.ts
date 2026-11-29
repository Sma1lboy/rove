/** The right column: tabs, the printer head, and the printed receipt. */
export const RECEIPT_CSS = `
.rc-panel { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--rc-pane); font: 13px/1.45 var(--rc-sans); color: var(--ink); }
.rc-tabs { flex: none; display: flex; align-items: center; gap: 2px; padding: 7px 10px; border-bottom: 1px solid var(--line); background: var(--rc-pane); }
.rc-tab { flex: 1; height: 28px; border-radius: 6px; font: 600 11.5px var(--rc-mono); color: var(--muted); display: inline-flex; align-items: center; justify-content: center; gap: 5px; border: 1px solid transparent; transition: background .16s, color .16s; white-space: nowrap; min-width: 0; }
.rc-tab:hover { color: var(--ink); background: var(--inset); }
.rc-tab[aria-selected="true"] { background: var(--rc-surface); color: var(--rc-ink-strong); border-color: var(--line); }
.rc-tab em { font-style: normal; font-size: 10px; color: var(--rc-green); }
.rc-view { flex: 1; min-height: 0; display: flex; min-width: 0; }
.rc-printer { flex: none; padding: 10px 14px 12px; background: var(--rc-housing); border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 7px; box-shadow: inset 0 1px 0 var(--rc-sheen); }
.rc-printer-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; font: 700 10px var(--rc-mono); letter-spacing: .09em; text-transform: uppercase; color: var(--muted); white-space: nowrap; }
.rc-led-group { display: flex; align-items: center; gap: 6px; min-width: 0; }
.rc-led { width: 7px; height: 7px; border-radius: 50%; background: var(--rc-idle); flex: none; transition: background .15s, box-shadow .15s; }
.rc-led.on { background: var(--rc-green); box-shadow: 0 0 6px var(--rc-green); }
.rc-led.flash { background: var(--rc-amber-bg); box-shadow: 0 0 10px var(--rc-amber); }
.rc-wave { display: inline-flex; align-items: flex-end; gap: 2px; height: 11px; margin-left: 4px; }
.rc-wave i { width: 2px; border-radius: 1px; background: var(--accent); opacity: .55; display: block; transition: height .22s ease; }
.rc-wave.on i { opacity: 1; }
.rc-feed { font-size: 9.5px; color: var(--rc-subtle); }
.rc-slit { height: 9px; border-radius: 99px; background: var(--rc-slit); box-shadow: inset 0 2px 4px rgb(0 0 0 / 70%), 0 1px 0 var(--rc-sheen); position: relative; overflow: hidden; }
.rc-slit::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--accent) 70%, transparent), transparent); transform: translateX(-100%); opacity: 0; }
.rc-slit.scan::after { animation: rc-scan .48s ease-out; }
.rc-well { flex: 1; min-height: 0; overflow-y: auto; padding: 0 16px 24px; background: var(--rc-well); position: relative; }
.rc-sheet { position: relative; background: var(--rc-receipt); color: var(--ink); margin: -3px auto 14px; padding: 18px 16px 24px; border-left: 1px solid var(--line); border-right: 1px solid var(--line); box-shadow: inset 0 12px 14px -10px rgb(0 0 0 / 28%), 0 12px 28px var(--rc-shadow), 0 2px 5px var(--rc-shadow-2); font: 500 11px var(--rc-mono); }
.rc-sheet::after { content: ""; position: absolute; left: -1px; right: -1px; bottom: -9px; height: 10px; background: linear-gradient(135deg, var(--rc-receipt) 50%, transparent 50%) -5px 0 / 10px 10px repeat-x, linear-gradient(225deg, var(--rc-receipt) 50%, transparent 50%) -5px 0 / 10px 10px repeat-x; filter: drop-shadow(0 2px 1px rgb(0 0 0 / 8%)); pointer-events: none; }
.rc-rcpt-brand { text-align: center; margin-bottom: 10px; }
.rc-rcpt-brand h2 { margin: 0; font: 800 13px var(--rc-mono); letter-spacing: .16em; color: var(--rc-ink-strong); }
.rc-rcpt-brand p { margin: 2px 0 0; font: 500 10px var(--rc-mono); color: var(--rc-subtle); }
.rc-hr { border: none; border-top: 1px dashed var(--line-active); margin: 10px 0; }
.rc-kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 3px 10px; margin: 0; font: 500 11px var(--rc-mono); color: var(--muted); }
.rc-kv dt { color: var(--rc-subtle); }
.rc-kv dd { margin: 0; text-align: right; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rc-items { display: flex; flex-direction: column; gap: 2px; }
.rc-item { display: block; width: 100%; text-align: left; border-radius: 5px; padding: 5px 6px; transition: background .14s; }
.rc-item:hover { background: color-mix(in srgb, var(--inset) 70%, transparent); }
.rc-item.fresh { animation: rc-print .46s cubic-bezier(.22, 1.32, .36, 1) both; }
.rc-line { display: flex; align-items: baseline; gap: 6px; font: 500 11px/1.4 var(--rc-mono); min-width: 0; }
.rc-time { color: var(--rc-subtle); font-size: 10px; flex: none; }
.rc-verb { font-weight: 700; font-size: 10px; padding: 0 4px; border-radius: 3px; flex: none; }
.rc-verb.EDIT { color: var(--accent); background: color-mix(in srgb, var(--accent) 13%, transparent); }
.rc-verb.TEST { color: var(--rc-green); background: color-mix(in srgb, var(--rc-green) 13%, transparent); }
.rc-verb.READ { color: var(--rc-blue); background: color-mix(in srgb, var(--rc-blue) 13%, transparent); }
.rc-verb.BASH { color: var(--rc-purple); background: color-mix(in srgb, var(--rc-purple) 14%, transparent); }
.rc-verb.ERR { color: var(--rc-red); background: color-mix(in srgb, var(--rc-red) 14%, transparent); }
.rc-verb.PR { color: var(--rc-amber-ink); background: var(--rc-amber-bg); }
.rc-desc { color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.rc-leader { flex: 1; min-width: 10px; border-bottom: 1px dotted var(--line-active); opacity: .5; transform: translateY(-3px); }
.rc-val { font-weight: 700; font-size: 10.5px; color: var(--rc-ink-strong); flex: none; }
.rc-val.pos { color: var(--rc-green); }
.rc-val.neg { color: var(--rc-red); }
.rc-detail { margin-top: 5px; padding: 5px 7px; border-radius: 4px; background: var(--inset); font: 500 10.5px/1.45 var(--rc-mono); color: var(--muted); white-space: pre-wrap; word-break: break-word; }
.rc-more { display: block; width: 100%; padding: 3px 6px 6px; text-align: center; font: 500 10px var(--rc-mono); color: var(--rc-subtle); }
.rc-more:hover { color: var(--ink); }
.rc-totals { display: flex; flex-direction: column; gap: 4px; font: 600 11px var(--rc-mono); }
.rc-tot { display: flex; align-items: baseline; gap: 6px; }
.rc-tot.grand { font-size: 13px; font-weight: 800; color: var(--rc-ink-strong); margin-top: 3px; }
.rc-decision { margin: 12px 0 4px; padding: 9px 10px 10px; border: 1px dashed var(--rc-red); border-radius: 5px; background: color-mix(in srgb, var(--rc-red) 6%, transparent); }
.rc-decision-h { font: 800 10px var(--rc-mono); letter-spacing: .09em; color: var(--rc-red); }
.rc-decision-q { margin: 5px 0 8px; font: 500 11.5px/1.5 var(--rc-sans); color: var(--rc-ink-strong); white-space: pre-wrap; overflow-wrap: anywhere; }
.rc-decision-opts { display: flex; flex-wrap: wrap; gap: 6px; }
.rc-decision-text { display: flex; gap: 6px; }
.rc-decision-text input { flex: 1; min-width: 0; padding: 4px 7px; border-radius: 4px; border: 1px solid var(--line); background: var(--rc-receipt); font: 11px var(--rc-mono); color: var(--ink); }
.rc-stampbtn { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 5px; font: 700 11px var(--rc-mono); color: var(--rc-red); border: 2px solid currentColor; transform: rotate(-1deg); transition: transform .12s, opacity .15s; }
.rc-stampbtn:hover { transform: rotate(-1deg) translateY(-1px); }
.rc-stampbtn.is-rec { background: var(--rc-red); border-color: var(--rc-red); color: #fff; }
.rc-stampbtn small { font: 600 9px var(--rc-mono); opacity: .85; letter-spacing: .05em; }
.rc-stampbtn:disabled { opacity: .45; cursor: default; transform: rotate(-1deg); }
.rc-stamp-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 14px 0 10px; }
.rc-seal { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 5px; font: 800 11px var(--rc-mono); letter-spacing: .08em; text-transform: uppercase; border: 3px double currentColor; box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 28%, transparent); transform: rotate(-2.2deg); user-select: none; white-space: nowrap; animation: rc-slam .34s cubic-bezier(.18, 1.45, .36, 1); }
.rc-seal.run { color: var(--rc-green); }
.rc-seal.wait { color: var(--rc-amber-ink); background: var(--rc-amber-bg); border-color: var(--rc-amber-ink); }
.rc-seal.err { color: var(--rc-red); }
.rc-seal.merged { color: var(--rc-purple); }
.rc-seal.idle { color: var(--rc-idle); }
.rc-stamp-note { font-size: 10px; color: var(--rc-subtle); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.rc-barwrap { display: flex; flex-direction: column; align-items: center; gap: 4px; padding-top: 6px; color: var(--rc-ink-strong); }
.rc-barcode { width: 100%; max-width: 260px; height: 36px; display: block; }
.rc-code { font: 600 9.5px var(--rc-mono); letter-spacing: .22em; color: var(--rc-subtle); }
.rc-claim { position: relative; margin: 12px -16px -6px; padding: 11px 16px 2px; background: var(--rc-receipt); border-top: 1px dashed var(--line-active); }
.rc-claim::before, .rc-claim::after { content: ""; position: absolute; top: -6px; width: 12px; height: 12px; border-radius: 50%; background: var(--rc-well); border: 1px solid var(--line); pointer-events: none; }
.rc-claim::before { left: -7px; }
.rc-claim::after { right: -7px; }
.rc-claim-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font: 600 10.5px var(--rc-mono); color: var(--muted); white-space: nowrap; min-width: 0; }
.rc-claim-row > span { overflow: hidden; text-overflow: ellipsis; }
.rc-claim-row b { color: var(--rc-ink-strong); }
.rc-tear { display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 4px; padding-top: 4px; font: 600 10.5px var(--rc-mono); color: var(--rc-subtle); }

@keyframes rc-scan { 0% { transform: translateX(-100%); opacity: 1; } 100% { transform: translateX(100%); opacity: 0; } }
@keyframes rc-slam { 0% { transform: scale(1.45) rotate(-9deg); opacity: .2; } 60% { transform: scale(.94) rotate(-1.6deg); opacity: 1; } 100% { transform: scale(1) rotate(-2.2deg); opacity: 1; } }
@keyframes rc-print { 0% { opacity: 0; transform: translateY(-7px); background: color-mix(in srgb, var(--accent) 22%, transparent); } 55% { opacity: 1; transform: translateY(1px); background: color-mix(in srgb, var(--accent) 12%, transparent); } 100% { opacity: 1; transform: none; background: transparent; } }
`
