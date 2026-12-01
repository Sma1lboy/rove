/** The centre column: the serif title header, the transcript as plain type, the bare input line and the foot. */
export const CSS_CENTER = `
.zen-head { flex: none; height: 54px; width: 100%; padding: 0 34px; border-bottom: 1px solid var(--z-hair); display: flex; align-items: center; justify-content: space-between; gap: 16px; background: var(--z-sheet); color: var(--z-ink); font: 13px/1.5 var(--z-sans); min-width: 0; }
.zen-head-left { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1 1 auto; }
.zen-head-left .zen-h1 { min-width: 6em; }
.zen-h1 { font: 600 17px/1.3 var(--z-serif); letter-spacing: .02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin: 0; min-width: 0; }
.zen-state { font-size: 11.5px; letter-spacing: .06em; color: var(--z-ink3); flex: none; white-space: nowrap; }
.zen-state[data-status="waiting"] { color: var(--z-wait); font-weight: 500; }
.zen-state[data-status="error"] { color: var(--z-err); font-weight: 500; }
.zen-state[data-status="running"] { color: var(--z-ok); }
.zen-state[data-status="done"] { color: var(--info); }
.zen-meta { display: flex; align-items: center; gap: 9px; font: 11px var(--z-mono); color: var(--z-ink3); flex: 0 1 auto; white-space: nowrap; min-width: 0; overflow: hidden; }
.zen-meta .zen-m { min-width: 0; overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; }
.zen-meta .zen-views { flex: none; }
/* Separators come with their item, so an item hidden at a narrower width takes its dot along. */
.zen-meta .zen-m + .zen-m::before, .zen-meta .zen-m + .zen-views::before { content: "·"; color: var(--z-ink4); margin-right: 9px; }
@media (max-width: 1440px) {
  .zen-meta .zen-m[data-k="repo"], .zen-meta .zen-m[data-k="model"] { display: none; }
  .zen-meta .zen-m[data-k="branch"]::before { content: none; }
}
.zen-head.zen-narrow .zen-meta .zen-views::before { content: none; }
.zen-meta .zen-views::before { font: 11px var(--z-mono); align-self: center; margin-right: -3px; }
.zen-meta .zen-trunc { overflow: hidden; text-overflow: ellipsis; max-width: 200px; }
.zen-views { display: flex; gap: 12px; font: 11px var(--z-sans); }
/* Rove's side views, after the switch: they open the panel, so they never read as pressed. */
.zen-meta .zen-sideviews { margin-left: 4px; padding-left: 14px; border-left: 1px solid var(--z-hair); }
.zen-meta .zen-sideviews::before { content: none; }
.zen-head.zen-narrow .zen-state { display: none; }
.zen-root .zen-vbtn { color: var(--z-ink4); position: relative; padding: 2px 0; transition: color .2s; }
.zen-root .zen-vbtn:hover { color: var(--z-ink); }
.zen-root .zen-vbtn[aria-pressed="true"] { color: var(--z-ink); font-weight: 600; }
.zen-vbtn[aria-pressed="true"]::after { content: ""; position: absolute; left: 0; right: 0; bottom: -2px; height: 1px; background: var(--z-ink); }

/* body: either the manuscript or Rove's terminal */
.zen-body { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--z-sheet); color: var(--z-ink); font: 13px/1.5 var(--z-sans); }
.zen-term { flex: 1; min-height: 0; min-width: 0; display: flex; }
.zen-stage { flex: 1; min-height: 0; position: relative; display: flex; }
.zen-scroll { flex: 1; min-width: 0; overflow-y: auto; padding: 24px 38px 26px 34px; font: 12.2px/1.76 var(--z-mono); scrollbar-width: none; }
.zen-scroll::-webkit-scrollbar { display: none; }
.zen-ruler { width: 14px; flex: none; display: flex; flex-direction: column; align-items: flex-end; padding: 28px 6px 28px 0; gap: 10px; pointer-events: none; overflow: hidden; }
.zen-tick { width: 4px; height: 1px; background: var(--z-hair-strong); flex: none; }
.zen-tick.zen-major { width: 8px; }
.zen-entry { margin-bottom: 15px; animation: zen-in .35s var(--z-ease) both; min-width: 0; }
.zen-prompt { display: flex; gap: 10px; font-weight: 500; padding-bottom: 10px; border-bottom: 1px solid var(--z-hair-soft); white-space: pre-wrap; word-break: break-word; }
.zen-prompt-mark { font-weight: 600; flex: none; }
.zen-tool { padding-left: 16px; border-left: 1px solid var(--z-hair); margin-bottom: 12px; min-width: 0; }
.zen-tool-head { display: flex; align-items: center; gap: 9px; font-size: 12px; min-width: 0; }
.zen-tool-dot { width: 5px; height: 5px; border-radius: 50%; flex: none; }
.zen-tool-verb { font-weight: 600; flex: none; }
.zen-tool-arg { color: var(--z-ink2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.zen-tool-time { margin-left: auto; padding-left: 8px; font-size: 10.5px; color: var(--z-ink4); flex: none; }
.zen-tool-out { margin-top: 4px; padding-left: 14px; font-size: 11.5px; color: var(--z-ink2); white-space: pre-wrap; word-break: break-word; }
.zen-tool[data-failed="true"] .zen-tool-out { color: var(--z-err); }
.zen-tool[data-failed="true"] .zen-tool-verb { color: var(--z-err); }
.zen-tdiff { margin-top: 6px; padding-left: 14px; font-size: 11.5px; line-height: 1.64; min-width: 0; }
.zen-dl { padding: 0 8px; border-left: 1.5px solid transparent; white-space: pre; overflow: hidden; text-overflow: ellipsis; }
.zen-dl.zen-a { background: var(--z-add-bg); border-left-color: var(--z-ok); color: var(--z-ok); }
.zen-dl.zen-r { background: var(--z-rem-bg); border-left-color: var(--z-err); color: var(--z-err); }
.zen-dl.zen-c { color: var(--z-ink3); }
.zen-say { font: 13px/1.78 var(--z-sans); max-width: 66ch; white-space: pre-wrap; word-break: break-word; }
.zen-say code { font: 11.5px var(--z-mono); border-bottom: 1px solid var(--z-hair-strong); padding: 0 2px; }
.zen-thought { font-size: 11.5px; color: var(--z-ink3); font-style: italic; padding-left: 16px; border-left: 1px solid var(--z-hair); margin-bottom: 12px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.zen-checklist { margin-top: 10px; padding-left: 16px; border-left: 1px solid var(--z-hair); display: flex; flex-direction: column; gap: 4px; font: 11.5px var(--z-mono); color: var(--z-ink2); white-space: pre-wrap; word-break: break-word; }
.zen-checklist .zen-wait { color: var(--z-wait); margin-right: 8px; }
.zen-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 22px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--z-hair-soft); }
.zen-root .zen-act { font: 500 12px var(--z-sans); color: var(--z-ink); border-bottom: 1px solid var(--z-hair-strong); padding-bottom: 2px; transition: border-color .2s, transform .2s var(--z-ease); }
.zen-root .zen-act[data-recommended="true"] { font-weight: 600; }
.zen-root .zen-act:hover { border-bottom-color: var(--z-ink); transform: translateY(-1px); }
.zen-system { font-size: 11px; color: var(--z-ink3); padding-left: 16px; border-left: 1px solid var(--z-hair); white-space: pre-wrap; word-break: break-word; }
.zen-cursor { display: inline-block; width: 6px; height: 13px; background: var(--z-ink); vertical-align: -2px; margin-left: 4px; animation: zen-blink 1.1s steps(1) infinite; }
@keyframes zen-blink { 50% { opacity: 0; } }
.zen-root .zen-more { font: 11px var(--z-mono); color: var(--z-ink4); border-bottom: 1px solid var(--z-hair); margin-bottom: 18px; }
.zen-root .zen-more:hover { color: var(--z-ink); }
.zen-quiet { color: var(--z-ink3); font: 300 12px var(--z-sans); padding: 8px 0; }

.zen-sigil { font: 600 13px var(--z-mono); }
.zen-hint { font: 10.5px var(--z-mono); color: var(--z-ink4); flex: none; }

/* foot: engine and model, the wait, hair-thin quota bars */
.zen-root.zen-tfoot { padding: 0 34px; background: var(--z-sheet); position: relative; width: 100%; }
.zen-foot-left { display: flex; align-items: center; gap: 12px; min-width: 0; white-space: nowrap; overflow: hidden; }
.zen-foot-left .zen-dim { color: var(--z-ink4); }
.zen-quotas { display: flex; align-items: center; gap: 18px; position: relative; flex: none; }
.zen-q { display: inline-flex; align-items: center; gap: 7px; padding: 6px 0; }
.zen-qtrack { width: 34px; height: 1px; background: var(--z-hair-strong); position: relative; }
.zen-qfill { position: absolute; left: 0; top: -.5px; height: 2px; }
.zen-qpop { position: absolute; right: 0; bottom: 34px; width: 280px; background: var(--z-sheet); border: 1px solid var(--z-hair-strong); padding: 16px 18px; box-shadow: 0 8px 28px rgb(0 0 0 / 12%); opacity: 0; transform: translateY(6px); pointer-events: none; transition: opacity .25s var(--z-ease), transform .25s var(--z-ease); z-index: 40; }
.zen-quotas:hover .zen-qpop, .zen-quotas:focus-within .zen-qpop { opacity: 1; transform: none; pointer-events: auto; transition-delay: .26s; }
.zen-qp-head { display: flex; justify-content: space-between; font: 500 11px var(--z-sans); color: var(--z-ink); padding-bottom: 8px; border-bottom: 1px solid var(--z-hair); margin-bottom: 10px; }
.zen-qp-row { display: grid; grid-template-columns: 92px 1fr 34px; align-items: center; gap: 10px; font-size: 10.5px; color: var(--z-ink2); margin-bottom: 8px; }
.zen-qp-row:last-child { margin-bottom: 0; }
.zen-qp-bar { height: 1px; background: var(--z-hair); position: relative; }
.zen-qp-bar i { position: absolute; left: 0; top: -.5px; height: 2px; }
.zen-qp-row span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* phone: the same sheet, narrower margins, no meta */
.zen-narrow .zen-scroll { padding: 18px 18px 20px 18px; }
.zen-narrow .zen-ruler { display: none; }
.zen-narrow .zen-hint { display: none; }
.zen-root.zen-tfoot.zen-narrow { padding: 0 18px; }
.zen-tfoot.zen-narrow .zen-quotas { gap: 10px; }
.zen-tfoot.zen-narrow .zen-qtrack { width: 22px; }
.zen-tfoot.zen-narrow .zen-qname, .zen-tfoot.zen-narrow .zen-foot-wait { display: none; }
.zen-head.zen-narrow { padding: 0 18px; height: 48px; }
.zen-head.zen-narrow .zen-meta .zen-m { display: none; }
.zen-head.zen-narrow .zen-h1 { font-size: 15px; }
`
