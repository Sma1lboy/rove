/** Palette, page frame, top bar, rail and centre. Ported from the swimlane mockup, classes prefixed `swl-`. */
export const CSS_SHELL = `
[data-swl] {
  --sw-void:#0c0b0a; --sw-rail:#121110; --sw-panel:#161513; --sw-elev:#1d1b18; --sw-stage:#11100e; --sw-inset:#23211e; --sw-deep:#100f0e; --sw-thumb:#282521; --sw-body:#12110f; --sw-foot:#11100e;
  --sw-hover:rgba(234,231,223,.055); --sw-line:rgba(234,231,223,.088); --sw-line-strong:rgba(234,231,223,.16); --sw-top-edge:rgba(255,250,240,.11);
  --sw-ink:#eeeae1; --sw-soft:#bfb9ae; --sw-muted:#8f897e; --sw-subtle:#666159; --sw-on-color:#141311;
  --sw-read:#61aaf2; --sw-write:#9aca86; --sw-bash:#e8a849; --sw-other:#6cc4b8; --sw-think:#9b87f5; --sw-wait:#f2c94c; --sw-error:#ec6f74; --sw-success:#9aca86; --sw-merged:#9b87f5;
  --sw-claude:#cc785c; --sw-codex:#9b87f5; --sw-gemini:#61aaf2;
  --sw-head:linear-gradient(180deg,#1b1916 0%,#161513 100%); --sw-bar:linear-gradient(180deg,#1c1a17 0%,#151412 100%);
  --sw-shadow:0 8px 30px rgba(0,0,0,.36); --sw-ticket:linear-gradient(180deg,rgba(255,250,240,.025),rgba(255,250,240,.008)); --sw-sel-base:#201d1a; --sw-stub:rgba(0,0,0,.25);
  --sw-dot:rgba(234,231,223,.08); --sw-pill-ink-read:#cce5ff; --sw-pill-ink-write:#dbf5d0; --sw-pill-ink-bash:#fde4b6; --sw-pill-ink-other:#d2f3ee; --sw-pill-ink-think:#dfd6ff; --sw-pill-ink-wait:#fff5cc; --sw-pill-ink-error:#ffd6d8;
  --sw-add-ink:#b5e0a2; --sw-rem-ink:#f4a0a4; --sw-code:#93c6fa; --sw-wait-ink:#fae18c; --sw-err-ink:#f69ca0;
  --sw-mono:"JetBrains Mono","SF Mono",ui-monospace,Menlo,Consolas,monospace; --sw-sans:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC",system-ui,sans-serif;
  --sw-jelly:cubic-bezier(.22,1.28,.36,1); --sw-smooth:cubic-bezier(.2,.8,.2,1);
  color:var(--sw-ink);
}
[data-swl="light"] {
  --sw-void:#e6e1d7; --sw-rail:#f3f0ea; --sw-panel:#f8f6f1; --sw-elev:#ffffff; --sw-stage:#f4f1eb; --sw-inset:#ece8e0; --sw-deep:#efebe4; --sw-thumb:#ffffff; --sw-body:#fbfaf7; --sw-foot:#f1eee8;
  --sw-hover:rgba(26,25,23,.05); --sw-line:rgba(26,25,23,.1); --sw-line-strong:rgba(26,25,23,.2); --sw-top-edge:rgba(255,255,255,.9);
  --sw-ink:#1a1917; --sw-soft:#3d3a35; --sw-muted:#5e5953; --sw-subtle:#8d877d; --sw-on-color:#ffffff;
  --sw-read:#1b6cc0; --sw-write:#2e7c4c; --sw-bash:#a8640f; --sw-other:#2a7f74; --sw-think:#7b5bb6; --sw-wait:#b8860b; --sw-error:#c0363d; --sw-success:#2e7c4c; --sw-merged:#7b5bb6;
  --sw-claude:#b5532f; --sw-codex:#7b5bb6; --sw-gemini:#1b6cc0;
  --sw-head:linear-gradient(180deg,#fdfcfa 0%,#f6f3ee 100%); --sw-bar:linear-gradient(180deg,#fdfcfa 0%,#f3f0ea 100%);
  --sw-shadow:0 6px 22px rgba(60,50,30,.10); --sw-ticket:linear-gradient(180deg,rgba(255,255,255,.7),rgba(255,255,255,.35)); --sw-sel-base:#fffaf6; --sw-stub:rgba(26,25,23,.04);
  --sw-dot:rgba(26,25,23,.09); --sw-pill-ink-read:#0f3f73; --sw-pill-ink-write:#1b4d2e; --sw-pill-ink-bash:#5e3806; --sw-pill-ink-other:#164a43; --sw-pill-ink-think:#43307a; --sw-pill-ink-wait:#5a4205; --sw-pill-ink-error:#7a1c21;
  --sw-add-ink:#1f6638; --sw-rem-ink:#8a2c31; --sw-code:#1b5fa8; --sw-wait-ink:#7a5a06; --sw-err-ink:#9d2a30;
}

/* ---------- page frame (Rove's own chrome: background, borders, padding only) ---------- */
[data-tp-pack$="swimlane"] body, [data-tp-pack$="swimlane"] #root { background:var(--paper); }
[data-tp-pack$="swimlane"] #root > div { background:
  radial-gradient(660px 380px at 14% 0%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 70%),
  radial-gradient(780px 440px at 80% 10%, color-mix(in srgb, var(--accent) 6%, transparent), transparent 72%), var(--paper); }

/* ---------- left strip (shell.frame) ---------- */
.swl-frame { display:flex; flex:1; min-height:0; min-width:0; }
.swl-pagewrap { display:flex; flex:1; min-width:0; min-height:0; }
.swl-pagewrap > * { flex:1; min-width:0; }
.swl-strip { width:42px; flex:none; margin:8px 0 8px 8px; padding:8px 0; display:flex; flex-direction:column; align-items:center; gap:6px; background:var(--sw-rail); border:1px solid var(--sw-line); border-radius:12px; }
.swl-sbtn { all:unset; position:relative; box-sizing:border-box; width:30px; height:30px; flex:none; display:grid; place-items:center; border-radius:8px; border:1px solid transparent; color:var(--sw-muted); cursor:pointer; transition:all .18s var(--sw-smooth); }
.swl-sbtn:hover { background:var(--sw-hover); color:var(--sw-ink); }
.swl-sbtn:focus-visible { outline:1px solid var(--sw-eng, var(--sw-claude)); }
.swl-sbtn[aria-pressed="true"], .swl-sbtn[aria-current="page"] { background:color-mix(in srgb, var(--sw-claude) 18%, var(--sw-elev)); border-color:color-mix(in srgb, var(--sw-claude) 42%, transparent); color:var(--sw-ink); }
.swl-sbtn:disabled { opacity:.4; cursor:default; }
.swl-spage { font:700 11px/1 var(--sw-mono); }
.swl-sbadge { position:absolute; top:-3px; right:-3px; min-width:14px; height:14px; padding:0 3px; box-sizing:border-box; border-radius:999px; background:var(--sw-wait); color:#151412; font:800 9px/14px var(--sw-mono); text-align:center; }
.swl-ssep { width:18px; height:1px; background:var(--sw-line); margin:2px 0; }
.swl-sspacer { flex:1; }
/* As the mockup does on a narrower window: the strip goes, the columns keep their room. */
@media (max-width: 1360px) { .swl-strip { display:none; } }

/* ---------- top bar ---------- */
.swl-topbar { height:40px; flex:none; display:flex; align-items:center; gap:12px; margin:8px 8px 0; padding:0 12px; background:var(--sw-bar); border:1px solid var(--sw-line); border-top-color:var(--sw-line-strong); border-radius:10px; box-shadow:0 4px 18px rgba(0,0,0,.2), inset 0 1px 0 rgba(255,250,240,.045); font-family:var(--sw-sans); font-size:13px; }
.swl-fold { all:unset; cursor:pointer; width:22px; height:22px; display:grid; place-items:center; border-radius:6px; color:var(--sw-muted); }
.swl-fold:hover { background:var(--sw-hover); color:var(--sw-ink); }
.swl-brand { display:flex; align-items:center; gap:8px; font:700 12.5px/1 var(--sw-mono); letter-spacing:.14em; color:var(--sw-ink); }
.swl-brand-mark { width:21px; height:21px; border-radius:6px; display:grid; place-items:center; background:linear-gradient(135deg, color-mix(in srgb, var(--sw-eng) 28%, var(--sw-inset)), var(--sw-panel)); border:1px solid color-mix(in srgb, var(--sw-eng) 48%, transparent); box-shadow:0 0 12px color-mix(in srgb, var(--sw-eng) 24%, transparent); color:var(--sw-ink); }
.swl-brand-sub { font-weight:600; font-size:10px; letter-spacing:.08em; color:color-mix(in srgb, var(--sw-eng) 78%, var(--sw-ink)); padding:2px 6px; border-radius:4px; background:color-mix(in srgb, var(--sw-eng) 12%, transparent); border:1px solid color-mix(in srgb, var(--sw-eng) 28%, transparent); }
.swl-pills { display:flex; align-items:center; gap:5px; margin-left:2px; }
.swl-pill { all:unset; box-sizing:border-box; display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border-radius:999px; font:500 11px/1.3 var(--sw-mono); background:var(--sw-hover); border:1px solid var(--sw-line); color:var(--sw-soft); cursor:pointer; transition:all .18s var(--sw-smooth); }
.swl-pill:hover { border-color:var(--sw-line-strong); color:var(--sw-ink); transform:translateY(-.5px); }
.swl-pill[aria-pressed="true"] { background:color-mix(in srgb, var(--sw-ink) 13%, transparent); border-color:color-mix(in srgb, var(--sw-ink) 34%, transparent); color:var(--sw-ink); }
.swl-pill.wait { background:color-mix(in srgb, var(--sw-wait) 13%, transparent); border-color:color-mix(in srgb, var(--sw-wait) 40%, transparent); color:var(--sw-wait-ink); }
.swl-pill.err { background:color-mix(in srgb, var(--sw-error) 12%, transparent); border-color:color-mix(in srgb, var(--sw-error) 36%, transparent); color:var(--sw-err-ink); }
.swl-pill b { font-weight:700; }
.swl-dot { width:6px; height:6px; border-radius:50%; flex:none; display:inline-block; }
.swl-top-center { flex:1; display:flex; justify-content:center; min-width:0; }
.swl-ecg { display:flex; align-items:center; gap:8px; padding:3px 11px; border-radius:999px; background:var(--sw-deep); border:1px solid var(--sw-line); box-shadow:inset 0 1px 4px rgba(0,0,0,.35); font:400 10.5px/1.3 var(--sw-mono); color:var(--sw-muted); white-space:nowrap; }
.swl-ecg svg { width:76px; height:18px; display:block; }
.swl-ecg-rate { color:var(--sw-success); font-weight:700; }
.swl-actions { display:flex; align-items:center; gap:7px; }
.swl-chip { all:unset; box-sizing:border-box; display:inline-flex; align-items:center; gap:5px; height:26px; padding:0 10px; border-radius:7px; border:1px solid var(--sw-line); background:var(--sw-elev); color:var(--sw-soft); font:500 11px/1 var(--sw-mono); cursor:pointer; transition:all .16s var(--sw-smooth); }
.swl-chip:hover { border-color:var(--sw-line-strong); color:var(--sw-ink); }
.swl-chip.accent { background:color-mix(in srgb, var(--sw-eng) 18%, var(--sw-elev)); border-color:color-mix(in srgb, var(--sw-eng) 48%, transparent); color:var(--sw-ink); }
.swl-seg2, .swl-segbar { margin:0; min-inline-size:0; }
.swl-seg2 { display:inline-flex; padding:2px; gap:2px; background:var(--sw-deep); border:1px solid var(--sw-line); border-radius:7px; }
.swl-seg2 button { all:unset; cursor:pointer; padding:3px 8px; border-radius:5px; font:600 10.5px/1.3 var(--sw-mono); color:var(--sw-muted); }
.swl-seg2 button[aria-pressed="true"] { background:var(--sw-thumb); color:var(--sw-ink); box-shadow:inset 0 1px 0 rgba(255,250,240,.08); }
[data-swl="light"] .swl-seg2 button[aria-pressed="true"] { box-shadow:0 1px 2px rgba(0,0,0,.08); }

/* ---------- rail ---------- */
.swl-rhead { padding:9px 10px 8px; display:flex; flex-direction:column; gap:7px; border-bottom:1px solid var(--sw-line); font-family:var(--sw-sans); }
.swl-search-row { display:flex; gap:6px; }
.swl-search { flex:1; display:flex; align-items:center; gap:6px; height:28px; padding:0 9px; border-radius:7px; background:var(--sw-deep); border:1px solid var(--sw-line); color:var(--sw-muted); }
.swl-search:focus-within { border-color:color-mix(in srgb, var(--sw-eng) 55%, transparent); }
.swl-search input { all:unset; width:100%; color:var(--sw-ink); font:400 12px/1 var(--sw-sans); }
.swl-search input::placeholder { color:var(--sw-subtle); }
.swl-new { all:unset; cursor:pointer; height:28px; padding:0 9px; border-radius:7px; border:1px dashed var(--sw-line-strong); background:var(--sw-hover); color:var(--sw-soft); font:600 11px/28px var(--sw-mono); white-space:nowrap; }
.swl-new:hover { border-style:solid; border-color:color-mix(in srgb, var(--sw-eng) 58%, transparent); color:var(--sw-ink); }
.swl-segbar { position:relative; display:grid; grid-template-columns:repeat(4,1fr); padding:2px; background:var(--sw-deep); border:1px solid var(--sw-line); border-radius:8px; }
.swl-seg-thumb { position:absolute; top:2px; bottom:2px; left:2px; width:calc(25% - 1px); border-radius:6px; background:var(--sw-thumb); border:1px solid var(--sw-line); transition:transform .34s var(--sw-jelly); pointer-events:none; }
.swl-seg-btn { all:unset; position:relative; z-index:1; cursor:pointer; text-align:center; padding:4px 0; font:600 10.5px/1.3 var(--sw-mono); color:var(--sw-muted); white-space:nowrap; }
.swl-seg-btn[aria-pressed="true"] { color:var(--sw-ink); }
.swl-ws { all:unset; box-sizing:border-box; width:calc(100% - 18px); margin:0 9px; display:flex; align-items:center; gap:6px; padding:9px 4px 4px; font:700 10px/1.2 var(--sw-mono); letter-spacing:.09em; text-transform:uppercase; color:var(--sw-subtle); cursor:pointer; }
.swl-ws:hover { color:var(--sw-muted); }
.swl-ws-dot { width:5px; height:5px; border-radius:2px; background:var(--sw-line-strong); flex:none; }
.swl-ws-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.swl-ws-count { margin-left:auto; font-weight:500; letter-spacing:0; font-size:9.5px; white-space:nowrap; }
.swl-ws-add { all:unset; cursor:pointer; width:16px; height:16px; display:grid; place-items:center; border-radius:4px; color:var(--sw-muted); opacity:0; }
.swl-ws:hover .swl-ws-add, .swl-ws-add:focus-visible { opacity:1; }
.swl-ws-add:hover { background:var(--sw-hover); color:var(--sw-ink); }
.swl-ticket { all:unset; box-sizing:border-box; display:block; position:relative; width:calc(100% - 18px); margin:0 9px 4px; border-radius:8px; border:1px solid color-mix(in srgb, var(--sw-ink) 7%, transparent); background:var(--sw-ticket); cursor:pointer; overflow:hidden; font-family:var(--sw-sans); transition:transform .18s var(--sw-jelly), border-color .18s ease, background .2s ease, box-shadow .2s ease; }
.swl-ticket::before { content:""; position:absolute; left:0; top:4px; bottom:4px; width:3px; border-radius:0 3px 3px 0; background:var(--sw-eng); opacity:.72; transition:opacity .18s ease, top .18s ease, bottom .18s ease; }
.swl-ticket:hover { background:color-mix(in srgb, var(--sw-eng) 10%, var(--sw-elev)); border-color:color-mix(in srgb, var(--sw-eng) 36%, transparent); transform:translateX(2px); }
.swl-ticket:hover::before { opacity:1; top:0; bottom:0; }
.swl-ticket:focus-visible { outline:1px solid var(--sw-eng); }
.swl-ticket[aria-current="true"] { background:repeating-linear-gradient(-45deg, color-mix(in srgb, var(--sw-eng) 15%, transparent) 0 6px, color-mix(in srgb, var(--sw-eng) 7%, transparent) 6px 12px), var(--sw-sel-base); border-color:color-mix(in srgb, var(--sw-eng) 68%, transparent); box-shadow:0 4px 16px rgba(0,0,0,.25), inset 0 1px 0 color-mix(in srgb, var(--sw-eng) 28%, transparent); transform:none; }
.swl-ticket[aria-current="true"]::before { width:4px; top:0; bottom:0; opacity:1; box-shadow:0 0 10px var(--sw-eng); }
.swl-ticket.st-waiting:not([aria-current="true"]) { border-color:color-mix(in srgb, var(--sw-wait) 28%, transparent); background:linear-gradient(90deg, color-mix(in srgb, var(--sw-wait) 8.5%, transparent), transparent 60%); }
.swl-ticket.st-error:not([aria-current="true"]) { border-color:color-mix(in srgb, var(--sw-error) 28%, transparent); background:linear-gradient(90deg, color-mix(in srgb, var(--sw-error) 8.5%, transparent), transparent 60%); }
.swl-ticket.stale { opacity:.6; }
.swl-tmain { display:flex; align-items:center; gap:7px; padding:6px 8px 6px 11px; }
.swl-eng { width:18px; height:18px; border-radius:5px; flex:none; display:grid; place-items:center; background:color-mix(in srgb, var(--sw-eng) 18%, var(--sw-panel)); border:1px solid color-mix(in srgb, var(--sw-eng) 42%, transparent); color:var(--sw-eng); font:700 10px/1 var(--sw-mono); }
.swl-ticket[aria-current="true"] .swl-eng { background:var(--sw-eng); color:var(--sw-on-color); border-color:transparent; }
.swl-tinfo { flex:1; min-width:0; }
.swl-ttitle { font-size:12px; font-weight:560; color:var(--sw-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; line-height:1.45; }
.swl-ticket.st-idle .swl-ttitle { color:var(--sw-soft); }
.swl-tsub { display:flex; align-items:center; gap:5px; font:400 9.8px/1.4 var(--sw-mono); color:var(--sw-muted); margin-top:1px; min-width:0; }
.swl-tsub .num { color:var(--sw-eng); opacity:.9; flex:none; }
.swl-tsub .wt { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.swl-st { flex:none; display:inline-flex; align-items:center; gap:4px; font:700 9.8px/1.3 var(--sw-mono); padding:2px 6px; border-radius:5px; white-space:nowrap; }
.swl-st.running { color:var(--sw-success); background:color-mix(in srgb, var(--sw-success) 11%, transparent); border:1px solid color-mix(in srgb, var(--sw-success) 25%, transparent); }
.swl-st.waiting { color:#161411; background:var(--sw-wait); box-shadow:0 0 12px color-mix(in srgb, var(--sw-wait) 38%, transparent); animation:swl-wait 2.1s ease-in-out infinite; }
.swl-st.error { color:var(--sw-err-ink); background:color-mix(in srgb, var(--sw-error) 20%, transparent); border:1px solid color-mix(in srgb, var(--sw-error) 44%, transparent); }
.swl-st.done { color:var(--sw-read); background:color-mix(in srgb, var(--sw-read) 13%, transparent); border:1px solid color-mix(in srgb, var(--sw-read) 32%, transparent); }
.swl-st.merged { color:var(--sw-merged); background:color-mix(in srgb, var(--sw-merged) 15%, transparent); border:1px solid color-mix(in srgb, var(--sw-merged) 34%, transparent); }
.swl-st.idle { color:var(--sw-subtle); background:transparent; padding:2px 3px; font-weight:500; }
.swl-eq { display:inline-flex; align-items:flex-end; gap:1.5px; height:9px; }
.swl-eq i { display:block; width:2px; background:var(--sw-success); border-radius:1px; animation:swl-eq .9s ease-in-out infinite; }
.swl-eq i:nth-child(1) { height:5px; } .swl-eq i:nth-child(2) { height:9px; animation-delay:.22s; } .swl-eq i:nth-child(3) { height:4px; animation-delay:.45s; }
@keyframes swl-eq { 0%,100% { transform:scaleY(.35); } 50% { transform:scaleY(1); } }
@keyframes swl-wait { 0%,100% { box-shadow:0 0 0 0 color-mix(in srgb, var(--sw-wait) 50%, transparent); } 50% { box-shadow:0 0 0 5px transparent; } }
.swl-stub { padding:5px 8px 6px 11px; border-top:1px dashed var(--sw-line-strong); background:var(--sw-stub); animation:swl-slide .24s var(--sw-jelly); }
@keyframes swl-slide { from { opacity:0; transform:translateY(-4px); } to { opacity:1; transform:none; } }
.swl-stub-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
.swl-stub-cell { background:color-mix(in srgb, var(--sw-ink) 4.5%, transparent); border:1px solid var(--sw-line); border-radius:5px; padding:2.5px 4px; text-align:center; font:400 9.8px/1.4 var(--sw-mono); color:var(--sw-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.swl-stub-cell span { color:var(--sw-muted); margin-right:3px; }
.swl-rfoot { padding:7px 10px; border-top:1px solid var(--sw-line); background:var(--sw-foot); display:flex; flex-direction:column; gap:5px; font:400 10px/1.3 var(--sw-mono); }
.swl-quota { all:unset; display:flex; align-items:center; gap:7px; color:var(--sw-muted); cursor:pointer; }
.swl-quota .ql { width:64px; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.swl-quota .bar { flex:1; height:4px; border-radius:99px; background:color-mix(in srgb, var(--sw-ink) 7%, transparent); overflow:hidden; }
.swl-quota .bar i { display:block; height:100%; border-radius:99px; }
.swl-quota .qv { width:30px; text-align:right; color:var(--sw-soft); }
.swl-rfoot-row { display:flex; align-items:center; gap:8px; color:var(--sw-subtle); }
.swl-rfoot-row button { all:unset; cursor:pointer; color:var(--sw-muted); }
.swl-rfoot-row button:hover { color:var(--sw-ink); }

@media (prefers-reduced-motion: reduce) { [data-swl] *, [data-swl] *::before, [data-swl] *::after { animation:none !important; transition:none !important; } }
`
