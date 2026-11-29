/** The centre: title bar, the framed log or terminal, the composer, the quota footer. */
export const CENTRE_CSS = `
.rc-head { flex: none; display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: var(--rc-pane); border-bottom: 1px solid var(--line); min-width: 0; font: 13px/1.45 var(--rc-sans); color: var(--ink); }
.rc-head-title[hidden] { display: none; }
.rc-head-title { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; }
.rc-head .rc-eng { width: 20px; height: 20px; border-radius: 5px; background: color-mix(in srgb, currentColor 16%, var(--rc-surface)); border: 1px solid color-mix(in srgb, currentColor 48%, transparent); }
.rc-head h1 { margin: 0; font: 700 13.5px var(--rc-sans); color: var(--rc-ink-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-meta { font: 500 10.5px var(--rc-mono); color: var(--muted); background: var(--inset); border: 1px solid var(--rc-line-faint); padding: 2px 7px; border-radius: 5px; white-space: nowrap; flex: none; max-width: 210px; overflow: hidden; text-overflow: ellipsis; }
.rc-seg { display: inline-flex; padding: 2px; border-radius: 6px; background: var(--inset); border: 1px solid var(--line); flex: none; }
.rc-seg button { padding: 3px 8px; border-radius: 4px; font: 600 10.5px var(--rc-mono); color: var(--muted); transition: background .15s, color .15s; white-space: nowrap; }
.rc-seg button[aria-pressed="true"], .rc-seg button[aria-selected="true"] { background: var(--rc-surface); color: var(--rc-ink-strong); }

.rc-body { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--rc-bezel); font: 13px/1.45 var(--rc-sans); }
.rc-banner { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 14px; font: 500 12px var(--rc-sans); border-bottom: 1px solid var(--line); color: var(--rc-ink-strong); }
.rc-banner.wait { background: color-mix(in srgb, var(--rc-amber-bg) 28%, var(--rc-pane)); }
.rc-banner.err { background: color-mix(in srgb, var(--rc-red) 12%, var(--rc-pane)); }
.rc-banner button { padding: 4px 10px; border-radius: 5px; font: 700 11px var(--rc-mono); background: var(--rc-amber-bg); color: var(--rc-amber-ink); border: 1px solid color-mix(in srgb, var(--rc-amber) 60%, transparent); flex: none; }
.rc-banner.err button { background: var(--rc-red); color: #fff; border-color: transparent; }
.rc-shell { flex: 1; min-height: 0; display: flex; flex-direction: column; margin: 8px; border-radius: 8px; background: var(--rc-term-bg); border: 1px solid var(--line); overflow: hidden; }
.rc-sub { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 5px 12px; border-bottom: 1px dashed var(--line); font: 500 10.5px var(--rc-mono); color: var(--rc-term-muted); background: color-mix(in srgb, var(--rc-term-bg) 70%, var(--rc-pane)); white-space: nowrap; min-width: 0; }
.rc-sub > span { overflow: hidden; text-overflow: ellipsis; }
.rc-dots { display: flex; gap: 5px; align-items: center; min-width: 0; }
.rc-dots i { width: 7px; height: 7px; border-radius: 50%; display: block; flex: none; opacity: .75; }
.rc-dots i:nth-child(1) { background: var(--rc-red); }
.rc-dots i:nth-child(2) { background: var(--rc-amber); }
.rc-dots i:nth-child(3) { background: var(--rc-green); }
.rc-dots span { margin-left: 6px; overflow: hidden; text-overflow: ellipsis; }
.rc-term { flex: 1; min-height: 0; min-width: 0; display: flex; }
.rc-term[hidden] { display: none; }
.rc-log { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px 18px; font: 12.5px/1.68 var(--rc-mono); color: var(--rc-term-ink); overflow-wrap: anywhere; }
.rc-log::-webkit-scrollbar, .rc-well::-webkit-scrollbar { width: 6px; height: 6px; }
.rc-log::-webkit-scrollbar-thumb, .rc-well::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--line-active) 45%, transparent); border-radius: 99px; }
.rc-earlier { margin-bottom: 10px; font-size: 11px; color: var(--rc-term-muted); text-align: center; border-bottom: 1px dashed var(--line); padding-bottom: 6px; }
.rc-prompt { display: flex; gap: 8px; margin: 4px 0 10px; padding: 7px 10px; border-radius: 6px; background: color-mix(in srgb, var(--inset) 55%, transparent); border-left: 2.5px solid var(--rc-eng-cur, var(--accent)); }
.rc-prompt .sig { color: var(--rc-eng-cur, var(--accent)); font-weight: 700; flex: none; }
.rc-prompt .txt { font: 12.5px/1.6 var(--rc-sans); color: var(--rc-ink-strong); white-space: pre-wrap; min-width: 0; }
.rc-sys { margin: 6px 0 10px; padding: 6px 10px; border-radius: 5px; font-size: 11.5px; color: var(--rc-term-muted); background: color-mix(in srgb, var(--inset) 36%, transparent); border: 1px dashed var(--line); white-space: pre-wrap; max-height: 7.5em; overflow: hidden; }
.rc-think { margin: 6px 0 10px; padding: 6px 10px; border-radius: 5px; font-size: 11.5px; color: var(--rc-term-muted); background: color-mix(in srgb, var(--inset) 36%, transparent); border: 1px dashed var(--line); white-space: pre-wrap; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.rc-tool { display: flex; align-items: baseline; gap: 8px; margin: 5px 0; font-size: 12px; min-width: 0; }
.rc-tool .bullet { width: 7px; height: 7px; border-radius: 50%; display: inline-block; flex: none; transform: translateY(-1px); background: var(--rc-add); }
.rc-tool .bullet.run { background: var(--rc-warn); animation: rc-pulse 1.2s infinite; }
.rc-tool .bullet.err { background: var(--rc-rem); }
.rc-tool .verb { font-weight: 700; color: var(--rc-ink-strong); flex: none; }
.rc-tool .arg { color: var(--rc-cmd); background: color-mix(in srgb, var(--rc-cmd) 10%, transparent); padding: 0 5px; border-radius: 4px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rc-tool .dur { margin-left: auto; font-size: 10.5px; color: var(--rc-term-muted); flex: none; padding-left: 8px; }
.rc-text { margin: 9px 0; color: var(--rc-term-ink); font: 13px/1.6 var(--rc-sans); white-space: pre-wrap; }
.rc-text code { font: 11.5px var(--rc-mono); padding: 1px 5px; border-radius: 4px; background: color-mix(in srgb, var(--rc-cmd) 11%, transparent); color: var(--rc-cmd); }
.rc-text strong { color: var(--rc-ink-strong); }
.rc-stream { margin: 6px 0 8px; padding: 7px 10px; border-radius: 5px; background: color-mix(in srgb, var(--inset) 38%, transparent); font: 11.5px/1.6 var(--rc-mono); color: var(--rc-term-muted); white-space: pre-wrap; max-height: 16em; overflow: auto; }
.rc-stream.is-failed { border-left: 2.5px solid var(--rc-rem); background: color-mix(in srgb, var(--rc-rem) 7%, transparent); }
.rc-stream .ok { color: var(--rc-add); font-weight: 700; }
.rc-stream .no { color: var(--rc-rem); font-weight: 700; }
.rc-diff { margin: 8px 0 12px; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; font-size: 11.5px; line-height: 1.55; }
.rc-diff-h { display: flex; justify-content: space-between; gap: 10px; padding: 4px 10px; background: color-mix(in srgb, var(--inset) 65%, transparent); border-bottom: 1px solid var(--rc-line-faint); color: var(--muted); font-weight: 600; }
.rc-diff-h > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rc-diff-h .add { color: var(--rc-add); }
.rc-diff-h .rem { color: var(--rc-rem); margin-left: 6px; }
.rc-diff pre { margin: 0; padding: 0 10px; white-space: pre-wrap; word-break: break-all; font: inherit; }
.rc-diff .dl-add { background: var(--rc-add-bg); color: var(--rc-add); }
.rc-diff .dl-rem { background: var(--rc-rem-bg); color: var(--rc-rem); }
.rc-diff .dl-ctx { color: var(--rc-term-muted); }
.rc-cursor { display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; color: var(--rc-term-muted); font-size: 12px; }
.rc-caret { display: inline-block; width: 7px; height: 14px; background: var(--rc-eng-cur, var(--accent)); animation: rc-blink 1s steps(2) infinite; }
.rc-empty { margin: 30px auto; text-align: center; color: var(--rc-term-muted); font-size: 12px; }

.rc-composer { flex: none; display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-top: 1px solid var(--rc-line-faint); background: color-mix(in srgb, var(--rc-term-bg) 60%, var(--rc-pane)); }
.rc-composer .chev { font: 700 13px var(--rc-mono); color: var(--rc-eng-cur, var(--accent)); }
.rc-composer input { flex: 1; min-width: 0; font: 12.5px var(--rc-mono); color: var(--rc-ink-strong); }
.rc-composer input::placeholder { color: var(--rc-subtle); }
.rc-send { padding: 4px 10px; border-radius: 5px; font: 700 11px var(--rc-mono); background: var(--ink); color: var(--rc-pane); white-space: nowrap; }
.rc-send:hover { opacity: .88; }
.rc-send:disabled { opacity: .45; cursor: default; }

.rc-foot { flex: none; display: flex; flex-direction: column; background: var(--rc-pane); border-top: 1px solid var(--line); font: 13px/1.45 var(--rc-sans); }
.rc-quota { display: flex; align-items: center; gap: 12px; padding: 6px 12px; font: 600 11px var(--rc-mono); color: var(--muted); white-space: nowrap; min-width: 0; overflow: hidden; }
.rc-quota .who { color: var(--rc-ink-strong); text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.rc-meter { display: flex; align-items: center; gap: 6px; flex: none; }
.rc-meter b { color: var(--ink); }
.rc-bar { width: 68px; height: 5px; border-radius: 99px; background: var(--inset); overflow: hidden; border: 1px solid var(--rc-line-faint); }
.rc-bar i { display: block; height: 100%; background: var(--rc-eng-cur, var(--accent)); border-radius: 99px; transition: width .35s ease; }
.rc-bar i.warn { background: var(--rc-amber); }
.rc-bar i.crit { background: var(--rc-red); }
.rc-quota .hint { margin-left: auto; font-size: 10px; color: var(--rc-subtle); overflow: hidden; text-overflow: ellipsis; }
.rc-subs { display: flex; align-items: center; gap: 6px; padding: 5px 12px 7px; border-top: 1px dashed var(--line); overflow-x: auto; font: 500 10.5px var(--rc-mono); color: var(--rc-subtle); white-space: nowrap; }
.rc-subchip { display: inline-flex; align-items: center; gap: 5px; padding: 2.5px 8px; border-radius: 5px; background: var(--rc-surface); border: 1px solid var(--rc-line-faint); color: var(--muted); flex: none; }
.rc-subchip b { color: var(--ink); font-weight: 600; }
.rc-subchip i { width: 5px; height: 5px; border-radius: 50%; background: var(--rc-green); }
.rc-subchip.working i { background: var(--rc-amber); animation: rc-pulse 1.2s infinite; }
.rc-subs .end { margin-left: auto; padding-left: 8px; }

@media (max-width: 560px) {
  .rc-head { padding: 6px 10px; }
  .rc-head-title { display: none; }
  .rc-head { justify-content: flex-end; }
  .rc-shell { margin: 6px; }
  .rc-log { padding: 10px 11px 14px; font-size: 12px; }
  .rc-sub > span:last-child { display: none; }
  .rc-quota { flex-wrap: wrap; gap: 4px 12px; white-space: normal; }
  .rc-quota .hint { display: none; }
  .rc-bar { width: 48px; }
}
/* phone bars */
.rc-ptop { height: 56px; padding: 0 10px; gap: 8px; }
.rc-ptop .rc-controls { gap: 6px; }
.rc-ptop .rc-ctrl { height: 40px; min-width: 40px; justify-content: center; padding: 0 9px; font-size: 13px; }
.rc-ptop .rc-switch button { height: 34px; }
.rc-cnt { display: inline-grid; place-items: center; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 4px; background: var(--rc-amber-bg); color: var(--rc-amber-ink); font: 700 10px var(--rc-mono); }
.rc-phead { min-height: 52px; justify-content: flex-start !important; }
.rc-phead .rc-head-title { display: flex; }
.rc-phead .rc-seg button { min-height: 36px; }
.rc-back { min-height: 40px; padding: 0 10px; border-radius: 6px; font: 600 12px var(--rc-mono); color: var(--ink); background: var(--rc-surface); border: 1px solid var(--line); flex: none; }
.rc-ptabs { overflow-x: auto; scrollbar-width: none; }
.rc-ptabs .rc-tab { flex: 1 0 auto; height: 40px; padding: 0 12px; }
.rc-pfeed { min-width: 0; }
.rc-pnav-wrap { flex: none; display: flex; flex-direction: column; background: var(--rc-pane); border-top: 1px solid var(--line); padding-bottom: env(safe-area-inset-bottom); }
.rc-pnav-wrap .rc-rail-foot { background: none; }
.rc-pnav { display: flex; gap: 4px; padding: 6px 8px; }
.rc-pnav button { flex: 1; min-width: 0; height: 40px; border-radius: 6px; font: 600 12px var(--rc-mono); color: var(--muted); background: var(--inset); border: 1px solid var(--rc-line-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rc-pnav button[aria-pressed="true"] { background: var(--rc-surface); color: var(--rc-ink-strong); border-color: var(--line-active); }
.rc-pnav button:disabled { opacity: .45; cursor: default; }
/* The mockup's phone: each pane a paper card on the desk, 8px in from the edges. */
@media (max-width: 560px) {
  :root[data-tp-pack$="receipt"] [data-tp-region="rail"],
  :root[data-tp-pack$="receipt"] [data-tp-region="workspace"] {
    box-sizing: border-box; margin: 8px; max-width: calc(100% - 16px); min-height: 0;
    background: var(--rc-pane); border: 1px solid var(--line); border-radius: 10px; overflow: hidden;
  }
}
@media (max-width: 560px) {
  .rc-new { height: 40px; }
  .rc-search { height: 40px; }
  .rc-search [data-tp-part="search"] { font-size: 16px; }
  .rc-pages button { min-height: 32px; }
  .rc-ws { min-height: 40px; padding-top: 2px; }
  .rc-ws > button:first-child, .rc-ws-add { min-height: 40px; }
  .rc-ws-add { opacity: 1; width: 32px; }
  .rc-composer { padding: 6px 8px; }
  .rc-composer .chev { display: none; }
  :root[data-tp-pack$="receipt"] .rc-composer [data-tp-part="composer-input"] { font-size: 15px; }
  .rc-row-main { min-height: 48px; }
}
@media (prefers-reduced-motion: reduce) {
  .rc-root *, .rc-root *::before, .rc-root *::after { animation: none !important; transition: none !important; }
}
`
