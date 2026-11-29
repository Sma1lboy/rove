/** Palette, top bar, rail and the centre cab. Ported from the mockup with every class prefixed `sw-`. */
export const CSS_CHROME = `
.sw {
  --sw-void:#0e0d0c; --sw-rail:#161513; --sw-card:#1b1917; --sw-inset:#24211e; --sw-elev:#2e2a25;
  --sw-line:#34302b; --sw-line-soft:#26231f; --sw-line-strong:#615950;
  --sw-ink:#f1ece2; --sw-ink2:#bdb5a8; --sw-ink3:#8a8277;
  --sw-run:#52c985; --sw-wait:#f0b849; --sw-err:#ec6f74; --sw-merged:#9b87f5; --sw-info:#61aaf2; --sw-idle:#7c756c;
  --sw-run-ink:#82e8ac; --sw-err-ink:#ffa2a6; --sw-merged-ink:#c9bdfd; --sw-info-ink:#a3c9f2; --sw-led:#f6d57d;
  --sw-head-a:#1d1b18; --sw-head-b:#171513; --sw-top-a:#1a1816; --sw-top-b:#141210; --sw-well:#100f0e; --sw-term:#121110;
  --sw-foot:#131210; --sw-on-sig:#11100e; --sw-shadow:rgba(0,0,0,.38); --sw-glass:rgba(255,255,255,.06);
  --map-bg:#111419; --map-grid:#1b2029; --map-river:rgba(97,170,242,.09); --map-river-edge:rgba(97,170,242,.22);
  --map-ink:#eeeae1; --map-muted:#939aa8; --map-trunk:#626a7a; --map-station:#141820; --map-plate:rgba(20,24,32,.92);
  --map-plate-border:rgba(255,255,255,.14); --map-shadow:rgba(0,0,0,.52); --map-frame:#2b2723;
  --sw-mono:"JetBrains Mono","SF Mono",Menlo,Consolas,ui-monospace,monospace;
  --sw-sans:-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC","Helvetica Neue",system-ui,sans-serif;
  --sw-jelly:cubic-bezier(.22,1.18,.36,1);
  color:var(--sw-ink); font:13px/1.45 var(--sw-sans); -webkit-font-smoothing:antialiased; box-sizing:border-box;
}
.sw[data-m=light] {
  --sw-void:#e9e2d2; --sw-rail:#f5efe2; --sw-card:#fbf8f1; --sw-inset:#ece4d3; --sw-elev:#e2d8c4;
  --sw-line:#d3c9b4; --sw-line-soft:#e3dac8; --sw-line-strong:#8b8170;
  --sw-ink:#1c1916; --sw-ink2:#4f483e; --sw-ink3:#7a7163;
  --sw-run:#1f9a5a; --sw-wait:#c98e1b; --sw-err:#d94d54; --sw-merged:#7d66e8; --sw-info:#1b6cc0; --sw-idle:#8b8170;
  --sw-run-ink:#16713f; --sw-err-ink:#a8262e; --sw-merged-ink:#5a43c2; --sw-info-ink:#1b5aa0; --sw-led:#f6d57d;
  --sw-head-a:#f8f3e8; --sw-head-b:#efe7d7; --sw-top-a:#f8f3e8; --sw-top-b:#ede5d4; --sw-well:#e6dece; --sw-term:#fbf8f1;
  --sw-foot:#efe8da; --sw-on-sig:#11100e; --sw-shadow:rgba(60,45,20,.16); --sw-glass:rgba(40,30,10,.08);
  --map-bg:#f5efe2; --map-grid:#e8e0cf; --map-river:rgba(97,170,242,.13); --map-river-edge:rgba(97,170,242,.28);
  --map-ink:#1c1916; --map-muted:#645c50; --map-trunk:#262320; --map-station:#fffdf8; --map-plate:rgba(255,253,248,.94);
  --map-plate-border:rgba(38,35,32,.16); --map-shadow:rgba(28,24,18,.15); --map-frame:#8b8170;
}
.sw *, .sw *::before, .sw *::after { box-sizing:border-box; }
:where(.sw) button { font:inherit; color:inherit; }
.sw .mono { font-family:var(--sw-mono); }
[data-tp-pack$="subway"] body { background-image:radial-gradient(color-mix(in srgb, var(--ink) 6%, transparent) 1px, transparent 1px); background-size:16px 16px; }

/* top bar */
.sw-top { display:flex; flex-direction:column; flex:none; }
.sw-ribbon { height:3px; display:flex; }
.sw-ribbon i { flex:1; }
.sw-bar { height:46px; background:linear-gradient(180deg,var(--sw-top-a),var(--sw-top-b)); border-bottom:1px solid var(--sw-line);
  display:flex; align-items:center; gap:13px; padding:0 14px; }
.sw-brand { all:unset; display:flex; align-items:center; gap:9px; flex:none; cursor:pointer; border-radius:6px; }
.sw-brand:focus-visible { outline:1px solid var(--sw-line-strong); }
.sw-roundel { width:28px; height:28px; border-radius:50%; border:4px solid #cc785c; position:relative; background:var(--sw-top-b);
  box-shadow:0 0 14px rgba(204,120,92,.34); flex:none; }
.sw-roundel::after { content:"R"; position:absolute; left:-5px; right:-5px; top:50%; margin-top:-5.5px; height:11px; line-height:11px; text-align:center;
  background:#2660c4; color:#fff; font:800 8px var(--sw-mono); letter-spacing:.08em; border-radius:2px; }
.sw-brand-text { display:flex; flex-direction:column; line-height:1.05; }
.sw-brand-name { font:800 13.5px var(--sw-mono); letter-spacing:.11em; color:var(--sw-ink); }
.sw-brand-sub { font:500 9.5px var(--sw-mono); letter-spacing:.05em; color:var(--sw-ink3); text-transform:uppercase; }
.sw-sigs { display:flex; align-items:center; gap:6px; flex:none; }
.sw-sig { display:inline-flex; align-items:center; gap:5px; padding:3px 9px; border-radius:999px; border:1px solid var(--sw-line);
  background:var(--sw-card); color:var(--sw-ink2); font:600 11px var(--sw-mono); cursor:pointer;
  transition:transform .16s var(--sw-jelly), border-color .15s, background .15s, color .15s; }
.sw-sig:hover { transform:translateY(-1px); border-color:var(--sw-line-strong); color:var(--sw-ink); }
.sw-sig.on { background:var(--sw-elev); border-color:var(--sw-ink2); color:var(--sw-ink); }
.sw-dot { width:7px; height:7px; border-radius:50%; flex:none; display:inline-block; }
.sw-dot.run { background:var(--sw-run); box-shadow:0 0 8px var(--sw-run); animation:sw-pulse 1.6s infinite; }
.sw-dot.wait { background:var(--sw-wait); box-shadow:0 0 6px color-mix(in srgb,var(--sw-wait) 55%,transparent); }
.sw-dot.err { background:var(--sw-err); box-shadow:0 0 8px var(--sw-err); animation:sw-blink 1.2s infinite; }
.sw-dot.done { background:var(--sw-info); }
.sw-dot.merged { background:var(--sw-merged); }
.sw-dot.idle { background:var(--sw-idle); }
.sw-led { text-align:left; flex:1; min-width:180px; height:28px; background:#0a0a09; border:1px solid #2d2925; border-radius:6px;
  box-shadow:inset 0 1px 4px rgba(0,0,0,.8); display:flex; align-items:center; gap:8px; padding:0 10px; overflow:hidden; position:relative; cursor:pointer; }
.sw-led::after { content:""; position:absolute; inset:0; pointer-events:none; background:repeating-linear-gradient(0deg,rgba(255,255,255,.024) 0 1px,transparent 1px 3px); }
.sw-led-tag { font:800 9.5px var(--sw-mono); color:#111; background:#f0b849; padding:1px 5px; border-radius:3px; letter-spacing:.06em; flex:none; }
.sw-led-text { font:600 11.5px var(--sw-mono); color:var(--sw-led); text-shadow:0 0 8px rgba(246,213,125,.35); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
.sw-acts { display:flex; align-items:center; gap:7px; flex:none; }
.sw-btn { display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 10px; border-radius:6px; border:1px solid var(--sw-line);
  background:var(--sw-card); color:var(--sw-ink2); font:600 11px var(--sw-mono); cursor:pointer; transition:all .16s var(--sw-jelly); }
.sw-btn:hover { background:var(--sw-elev); color:var(--sw-ink); border-color:var(--sw-line-strong); transform:translateY(-1px); }
.sw-btn.on { border-color:#cc785c; color:var(--sw-ink); background:rgba(204,120,92,.18); }
.sw-btn svg { width:13px; height:13px; flex:none; }
.sw-clock { font:700 12px var(--sw-mono); font-variant-numeric:tabular-nums; color:var(--sw-ink); background:var(--sw-well);
  border:1px solid var(--sw-line); padding:4px 9px; border-radius:6px; letter-spacing:.04em; }
@media (max-width:1280px) { .sw-sigs { display:none; } }

/* rail */
.sw-rhead { padding:10px 12px 8px; display:flex; align-items:center; gap:8px; border-bottom:1px solid var(--sw-line-soft); }
.sw-rtitle { flex:none; font:700 11.5px var(--sw-mono); letter-spacing:.08em; color:var(--sw-ink2); text-transform:uppercase; white-space:nowrap; }
.sw-pages { display:flex; gap:2px; margin-left:auto; min-width:0; overflow:hidden; }
.sw-page { all:unset; cursor:pointer; font:600 10px var(--sw-mono); color:var(--sw-ink3); padding:1px 5px; border-radius:4px; white-space:nowrap; }
.sw-page:hover, .sw-page.on { color:var(--sw-ink); background:var(--sw-inset); }
.sw-page:focus-visible { outline:1px solid var(--sw-line-strong); }
.sw-rcount { font:600 10.5px var(--sw-mono); color:var(--sw-ink3); background:var(--sw-inset); padding:1px 6px; border-radius:99px; white-space:nowrap; flex:none; }
.sw-newline { margin:8px 10px 5px; position:relative; display:flex; align-items:center; justify-content:center; gap:7px; padding:6px 12px; border-radius:8px;
  border:1px dashed var(--sw-line-strong); background:linear-gradient(180deg,var(--sw-glass),transparent); color:var(--sw-ink2);
  font:600 11.5px var(--sw-mono); cursor:pointer; transition:all .18s var(--sw-jelly); width:calc(100% - 20px); }
.sw-newline::before, .sw-newline::after { content:""; position:absolute; top:50%; width:9px; height:9px; margin-top:-4.5px; border-radius:50%;
  background:var(--sw-rail); border:1px solid var(--sw-line-strong); }
.sw-newline::before { left:-5px; } .sw-newline::after { right:-5px; }
.sw-newline:hover { border-color:#cc785c; color:var(--sw-ink); background:rgba(204,120,92,.14); transform:translateY(-1px); }
.sw-filters { display:flex; gap:4px; padding:3px 10px 7px; border-bottom:1px solid var(--sw-line-soft); }
.sw-fchip { flex:1; text-align:center; padding:3px 4px; border-radius:5px; border:1px solid transparent; background:transparent; color:var(--sw-ink3);
  font:600 10.5px var(--sw-mono); cursor:pointer; transition:all .15s ease; white-space:nowrap; }
.sw-fchip:hover { color:var(--sw-ink); background:var(--sw-inset); }
.sw-fchip.on { background:var(--sw-elev); border-color:var(--sw-line-strong); color:var(--sw-ink); }
.sw-fchip b { font-weight:600; color:var(--sw-ink3); margin-left:3px; }

.sw-zone { display:flex; align-items:center; gap:6px; padding:9px 14px 4px; user-select:none; cursor:pointer; width:100%; border:0; background:none; text-align:left; }
.sw-zone:focus-visible { outline:1px solid var(--sw-line-strong); }
.sw-zcode { font:800 9px var(--sw-mono); padding:1px 5px; border-radius:3px; background:var(--sw-elev); color:var(--sw-ink2); letter-spacing:.05em; flex:none; }
.sw-zname { font:700 11.5px var(--sw-mono); color:var(--sw-ink); letter-spacing:.03em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sw-ztrunk { font:500 10px var(--sw-mono); color:var(--sw-ink3); margin-left:auto; white-space:nowrap; flex:none; }
.sw-zfold { font:600 10px var(--sw-mono); color:var(--sw-ink3); flex:none; width:10px; }
.sw-zadd { all:unset; cursor:pointer; color:var(--sw-ink3); font:700 12px var(--sw-mono); padding:0 4px; border-radius:4px; flex:none; }
.sw-zadd:hover { color:var(--sw-ink); background:var(--sw-inset); }

.sw-tw { position:relative; padding:0 9px 4px 20px; }
.sw-tw::before { content:""; position:absolute; left:13px; top:0; bottom:0; width:2px; background:var(--sw-line-strong); opacity:.55; }
.sw-ticket { --eng:#cc785c; all:unset; box-sizing:border-box; display:block; width:100%; position:relative; border-radius:8px; cursor:pointer;
  border:1px solid var(--sw-glass); padding:5.5px 9px;
  background:linear-gradient(135deg,color-mix(in srgb,var(--eng) 10%,var(--sw-card)),var(--sw-card) 68%);
  transition:transform .18s var(--sw-jelly), border-color .16s, background .18s, box-shadow .18s; }
.sw-ticket::before { content:""; position:absolute; left:-8px; top:15px; width:7px; height:2px; background:color-mix(in srgb,var(--eng) 70%,var(--sw-line-strong)); }
.sw-ticket:hover { transform:translateX(2px); border-color:color-mix(in srgb,var(--eng) 55%,var(--sw-line)); }
.sw-ticket:focus-visible { outline:2px solid var(--eng); outline-offset:1px; }
.sw-ticket.stale { opacity:.6; }
.sw-ticket.sel { padding:7px 9px 7px 12px; border-color:var(--eng);
  background:repeating-linear-gradient(-45deg,color-mix(in srgb,var(--eng) 11%,transparent) 0 7px,transparent 7px 14px),
    linear-gradient(135deg,color-mix(in srgb,var(--eng) 24%,var(--sw-card)),var(--sw-card) 76%);
  box-shadow:0 0 0 1px color-mix(in srgb,var(--eng) 48%,transparent),0 6px 18px var(--sw-shadow); }
.sw-ticket.sel::after { content:""; position:absolute; left:0; top:0; bottom:0; width:6px; border-radius:7px 0 0 7px;
  background:repeating-linear-gradient(-45deg,var(--eng) 0 4px,rgba(16,15,13,.6) 4px 7px); }
.sw-ltop { display:flex; align-items:center; gap:7px; }
.sw-bullet { width:23px; height:23px; border-radius:50%; background:var(--eng); color:var(--sw-on-sig); font:800 10px var(--sw-mono);
  display:grid; place-items:center; flex:none; position:relative; letter-spacing:-.02em;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.38),0 1px 4px rgba(0,0,0,.45); }
.sw-bullet.run::after { content:""; position:absolute; inset:-3px; border-radius:50%; border:1.5px solid var(--sw-run); animation:sw-ping 2s cubic-bezier(0,0,.2,1) infinite; }
.sw-bullet.err::after { content:""; position:absolute; inset:-3px; border-radius:50%; border:1.5px solid var(--sw-err); animation:sw-blink 1s infinite; }
.sw-ltitle { flex:1; min-width:0; font:600 12.2px var(--sw-sans); color:var(--sw-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sw-pill { flex:none; font:700 9.5px var(--sw-mono); padding:1.5px 6px; border-radius:4px; letter-spacing:.02em; display:inline-flex; align-items:center; gap:3.5px; white-space:nowrap; }
.sw-pill.run { background:color-mix(in srgb,var(--sw-run) 16%,transparent); color:var(--sw-run-ink); border:1px solid color-mix(in srgb,var(--sw-run) 38%,transparent); }
.sw-pill.wait { background:var(--sw-wait); color:#14120e; border:1px solid #f7cf78; }
.sw-pill.err { background:repeating-linear-gradient(-45deg,color-mix(in srgb,var(--sw-err) 30%,transparent) 0 4px,color-mix(in srgb,var(--sw-err) 14%,transparent) 4px 8px);
  color:var(--sw-err-ink); border:1px solid color-mix(in srgb,var(--sw-err) 60%,transparent); }
.sw-pill.merged { background:color-mix(in srgb,var(--sw-merged) 20%,transparent); color:var(--sw-merged-ink); border:1px solid color-mix(in srgb,var(--sw-merged) 42%,transparent); }
.sw-pill.done { background:color-mix(in srgb,var(--sw-info) 16%,transparent); color:var(--sw-info-ink); border:1px solid color-mix(in srgb,var(--sw-info) 40%,transparent); }
.sw-pill.idle { background:var(--sw-glass); color:var(--sw-ink3); border:1px solid var(--sw-glass); }
.sw-lsub { margin-top:4px; padding-left:30px; display:flex; align-items:center; gap:8px; min-width:0; }
.sw-lbranch { font:500 10.2px var(--sw-mono); color:var(--sw-ink3); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
.sw-mini { margin-left:auto; display:flex; align-items:center; flex:none; position:relative; }
.sw-mtrack { width:11px; height:2px; background:color-mix(in srgb,var(--eng) 72%,#555); }
.sw-mdot { width:5.5px; height:5.5px; border-radius:50%; background:var(--sw-rail); border:1.5px solid var(--eng); }
.sw-mdot.done { background:var(--eng); }
.sw-mdot.pr { width:7.5px; height:7.5px; background:#fff; border:2px solid var(--sw-merged); box-shadow:0 0 0 1px var(--sw-top-b); }
.sw-mdot.dirty { border-style:dashed; }
.sw-mtrain { position:absolute; top:50%; width:8px; height:4px; margin-top:-2px; border-radius:2px; background:#fff; box-shadow:0 0 8px var(--sw-run); animation:sw-cruise 2.4s linear infinite; }
.sw-stub { margin-top:7px; padding-top:6px; border-top:1px dashed color-mix(in srgb,var(--sw-ink) 20%,transparent); display:grid; grid-template-columns:repeat(auto-fit,minmax(0,1fr)); gap:5px; }
.sw-stub div { background:color-mix(in srgb,var(--sw-void) 62%,transparent); border:1px solid var(--sw-glass); border-radius:5px; padding:3px 5px; text-align:center; }
.sw-stub small { display:block; font:600 8.5px var(--sw-mono); color:var(--sw-ink3); text-transform:uppercase; }
.sw-stub b { font:700 11px var(--sw-mono); color:var(--sw-ink); }

.sw-rfoot { border-top:1px solid var(--sw-line); background:var(--sw-foot); padding:7px 11px; display:flex; flex-direction:column; gap:5px; }
.sw-power { display:grid; grid-template-columns:76px 1fr 74px; align-items:center; gap:8px; font:600 10.5px var(--sw-mono); color:var(--sw-ink2); }
.sw-power > span:first-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sw-power > span:last-child { text-align:right; white-space:nowrap; }
.sw-pbar { height:5px; border-radius:99px; background:var(--sw-inset); overflow:hidden; }
.sw-pbar i { display:block; height:100%; border-radius:99px; transition:width .4s ease; }
.sw-rlinks { display:flex; gap:6px; justify-content:flex-end; margin-top:1px; }
.sw-rlink { all:unset; cursor:pointer; font:600 10px var(--sw-mono); color:var(--sw-ink3); padding:1px 6px; border-radius:4px; }
.sw-rlink:hover, .sw-rlink:focus-visible { color:var(--sw-ink); background:var(--sw-inset); }

@keyframes sw-pulse { 0%,100% { opacity:1 } 50% { opacity:.35 } }
@keyframes sw-blink { 0%,100% { opacity:1 } 50% { opacity:.25 } }
@keyframes sw-ping { 0% { transform:scale(.95); opacity:.9 } 75%,100% { transform:scale(1.42); opacity:0 } }
@keyframes sw-cruise { 0% { left:2px; opacity:0 } 12%,88% { opacity:1 } 100% { left:calc(100% - 10px); opacity:0 } }
@keyframes sw-aurora { 0% { background-position:0% 50% } 100% { background-position:200% 50% } }
@keyframes sw-dash { from { stroke-dashoffset:24 } to { stroke-dashoffset:0 } }
@keyframes sw-blinkcur { 0%,49% { opacity:1 } 50%,100% { opacity:0 } }
@media (prefers-reduced-motion: reduce) { .sw *, .sw *::before, .sw *::after { animation:none !important; transition:none !important; } }
`
