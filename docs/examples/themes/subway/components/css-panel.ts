/** The centre cab, the right column's tabs, map and inspector. */
export const CSS_PANEL = `
/* centre cab */
.sw-cab { contain:inline-size; flex:1; min-height:0; min-width:0; display:flex; flex-direction:column; background:var(--sw-rail); }
.sw-cabhead { padding:9px 13px; border-bottom:1px solid var(--sw-line-soft); background:linear-gradient(180deg,var(--sw-head-a),var(--sw-head-b));
  display:flex; align-items:center; gap:10px; }
.sw-cabhead .sw-bullet { width:28px; height:28px; font-size:11px; }
.sw-cabmeta { flex:1; min-width:0; }
.sw-cabrow { display:flex; align-items:center; gap:7px; min-width:0; }
.sw-cabtitle { font:700 13.5px var(--sw-sans); color:var(--sw-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
.sw-cabsub { margin-top:2px; font:500 10.8px var(--sw-mono); color:var(--sw-ink3); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sw-seg { display:inline-flex; background:var(--sw-well); border:1px solid var(--sw-line); border-radius:7px; padding:2px; flex:none; }
.sw-seg button { border:0; background:transparent; color:var(--sw-ink3); font:600 11px var(--sw-mono); padding:3px 9px; border-radius:5px; cursor:pointer; transition:all .16s ease; }
.sw-seg button.on { background:var(--sw-elev); color:var(--sw-ink); }
.sw-lcd { height:31px; flex:none; background:var(--sw-well); border-bottom:1px solid var(--sw-line-soft); padding:0 12px; display:flex; align-items:center; gap:7px;
  font:600 10.5px var(--sw-mono); overflow:hidden; }
.sw-lcd-dir { color:#111; padding:1px 6px; border-radius:3px; font-weight:800; flex:none; }
.sw-stops { display:flex; align-items:center; gap:4px; flex:1; min-width:0; overflow-x:auto; color:var(--sw-ink3); scrollbar-width:none; }
.sw-stops::-webkit-scrollbar { height:0; }
.sw-stop { all:unset; display:inline-flex; align-items:center; gap:3px; white-space:nowrap; flex:none; cursor:pointer; padding:1.5px 5px; border-radius:4px; }
.sw-stop:hover, .sw-stop:focus-visible { background:var(--sw-inset); color:var(--sw-ink); }
.sw-stop.now { color:var(--sw-ink); background:color-mix(in srgb,var(--sw-ink) 9%,transparent); }
.sw-arrow { color:var(--sw-line-strong); flex:none; }
.sw-termwrap { flex:1; min-height:0; display:flex; flex-direction:column; }
.sw-log { flex:1; min-height:0; overflow-y:auto; background:var(--sw-term); padding:13px 15px; font:12.2px/1.62 var(--sw-mono); color:var(--sw-ink); }
.sw-prompt { background:color-mix(in srgb,var(--sw-info) 9%,transparent); border-left:2.5px solid #61aaf2; padding:6px 10px; border-radius:0 6px 6px 0; margin:4px 0 11px;
  color:var(--sw-ink); font:12.5px/1.55 var(--sw-sans); white-space:pre-wrap; overflow-wrap:anywhere; }
.sw-prompt > span:first-child { font-family:var(--sw-mono); color:#61aaf2; font-weight:700; margin-right:6px; }
.sw-tool { display:flex; align-items:baseline; gap:7px; margin:4px 0; min-width:0; }
.sw-tool i { width:7px; height:7px; border-radius:50%; flex:none; position:relative; top:-1px; background:var(--sw-run); }
.sw-tool i.err { background:var(--sw-err); }
.sw-tool i.live { background:var(--sw-wait); animation:sw-pulse 1.2s infinite; }
.sw-verb { color:var(--sw-wait); font-weight:700; flex:none; }
.sw-arg { color:var(--sw-info-ink); background:color-mix(in srgb,var(--sw-info) 10%,transparent); padding:0 5px; border-radius:3px; min-width:0;
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sw-dim { color:var(--sw-ink3); font-size:11.2px; flex:none; white-space:nowrap; }
.sw-text { margin:8px 0; color:var(--sw-ink); font:12.8px/1.58 var(--sw-sans); white-space:pre-wrap; overflow-wrap:anywhere;
  display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:14; overflow:hidden; }
.sw-sys { color:var(--sw-ink3); font-size:11.5px; margin:5px 0 8px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sw-alert { margin:9px 0; padding:9px 11px; border-radius:7px; border:1px solid color-mix(in srgb,var(--sw-err) 45%,transparent);
  background:color-mix(in srgb,var(--sw-err) 10%,transparent); color:var(--sw-err-ink); font-size:12px; }
.sw-waitbox { margin:9px 0; padding:9px 11px; border-radius:7px; border:1px solid color-mix(in srgb,var(--sw-wait) 45%,transparent);
  background:color-mix(in srgb,var(--sw-wait) 10%,transparent); color:var(--sw-ink); font-size:12px; }
.sw-streaming { margin-top:9px; color:var(--sw-ink3); }
.sw-cursor { display:inline-block; width:7px; height:13px; background:var(--sw-ink); vertical-align:middle; margin-left:4px; animation:sw-blinkcur 1s steps(2) infinite; }
.sw-empty { color:var(--sw-ink3); font:12px var(--sw-mono); padding:18px 4px; }
.sw-term { flex:1; min-height:0; display:flex; background:var(--sw-term); }
.sw-aurora { height:2px; flex:none; background:linear-gradient(90deg,transparent,#cc785c,var(--sw-run),#61aaf2,transparent); background-size:200% 100%;
  animation:sw-aurora 4s linear infinite; opacity:.15; }
.sw-aurora.on { opacity:.8; }
.sw-held { flex:none; display:flex; flex-wrap:wrap; align-items:center; gap:8px 10px; margin:0 11px 8px; padding:9px 11px; border-radius:7px; border:1px solid color-mix(in srgb,var(--sw-wait) 55%,transparent); background:color-mix(in srgb,var(--sw-wait) 10%,transparent); font:500 12px/1.45 var(--sw-sans); color:var(--sw-ink); }
.sw-held-tag { font:800 10px/1 var(--sw-mono); letter-spacing:.06em; color:var(--sw-wait); white-space:nowrap; }
.sw-held-q { flex:1 1 240px; min-width:0; }
.sw-held-opts { display:flex; flex-wrap:wrap; gap:6px; }
.sw-composer { flex:none; background:var(--sw-foot); padding:8px 11px; display:flex; align-items:center; gap:8px; margin:0; }
.sw-glyph { color:#cc785c; font:800 13px var(--sw-mono); }
.sw-composer input { flex:1; min-width:0; background:var(--sw-well); border:1px solid var(--sw-line); border-radius:7px; padding:6px 10px; color:var(--sw-ink);
  font:12.2px var(--sw-mono); outline:none; transition:border-color .15s; }
.sw-composer input:focus { border-color:#cc785c; }
.sw-composer button { padding:6px 11px; border-radius:7px; border:1px solid var(--sw-line-strong); background:var(--sw-elev); color:var(--sw-ink);
  font:700 11px var(--sw-mono); cursor:pointer; transition:all .15s; white-space:nowrap; }
.sw-composer button:hover { background:#cc785c; color:#111; border-color:#cc785c; }
.sw-cabfoot { contain:inline-size; min-width:0; flex:none; border-top:1px solid var(--sw-line); background:var(--sw-foot); padding:6px 10px; display:flex; align-items:center; gap:6px;
  font:600 10.2px var(--sw-mono); color:var(--sw-ink2); overflow-x:auto; scrollbar-width:none; }
.sw-car { all:unset; display:inline-flex; align-items:center; gap:5px; padding:2px 7px; border-radius:5px; background:var(--sw-card);
  border:1px solid var(--sw-line); white-space:nowrap; flex:none; cursor:default; max-width:220px; overflow:hidden; text-overflow:ellipsis; }
button.sw-car { cursor:pointer; }
button.sw-car:hover, button.sw-car:focus-visible { border-color:var(--sw-line-strong); color:var(--sw-ink); }
.sw-car.on { border-color:var(--sw-ink2); color:var(--sw-ink); }
.sw-car i { width:6px; height:6px; border-radius:50%; display:inline-block; flex:none; }
.sw-cab.narrow .sw-cabhead { padding:7px 10px; }
.sw-cab.narrow .sw-log { padding:10px 11px; }
.sw-cab.narrow .sw-seg button { padding:3px 7px; }

/* right column */
.sw-panel { flex:1; min-height:0; min-width:0; display:flex; flex-direction:column; background:var(--sw-rail); overflow:hidden; }
.sw-tabs { height:42px; flex:none; border-bottom:1px solid var(--sw-line-soft); background:linear-gradient(180deg,var(--sw-head-a),var(--sw-head-b));
  padding:0 10px; display:flex; align-items:center; gap:3px; overflow-x:auto; scrollbar-width:none; }
.sw-tab { border:1px solid transparent; background:transparent; color:var(--sw-ink3); font:600 11.5px var(--sw-mono); padding:5px 9px; border-radius:7px;
  cursor:pointer; display:inline-flex; align-items:center; gap:5px; transition:all .16s var(--sw-jelly); white-space:nowrap; flex:none; }
.sw-tab.x { padding:5px 6px; font-size:10.5px; }
.sw-tab:hover { color:var(--sw-ink); background:var(--sw-glass); }
.sw-tab.on { background:var(--sw-elev); border-color:var(--sw-line-strong); color:var(--sw-ink); }
.sw-tab em { font-style:normal; font-size:10px; color:var(--sw-run); }
.sw-prtop { all:unset; margin-left:auto; font:700 10.5px var(--sw-mono); padding:3px 8px; border-radius:99px; display:inline-flex; align-items:center; gap:5px; white-space:nowrap; flex:none; cursor:pointer; }
.sw-prtop.merged { background:color-mix(in srgb,var(--sw-merged) 20%,transparent); color:var(--sw-merged-ink); border:1px solid color-mix(in srgb,var(--sw-merged) 45%,transparent); }
.sw-prtop.open { background:color-mix(in srgb,var(--sw-run) 16%,transparent); color:var(--sw-run-ink); border:1px solid color-mix(in srgb,var(--sw-run) 40%,transparent); }
.sw-prtop.other { background:color-mix(in srgb,var(--sw-wait) 18%,transparent); color:var(--sw-wait); border:1px solid color-mix(in srgb,var(--sw-wait) 45%,transparent); }
.sw-prtop.none { background:var(--sw-inset); color:var(--sw-ink3); border:1px solid var(--sw-line); cursor:default; }
.sw-rview { flex:1; min-height:0; display:flex; flex-direction:column; overflow:hidden; }
.sw-stagewrap { padding:9px 10px 8px; flex:0 1 468px; min-height:300px; display:flex; flex-direction:column; }
.sw-stage { flex:1; min-height:0; position:relative; border-radius:10px; background-color:var(--map-bg);
  background-image:linear-gradient(to right,var(--map-grid) 1px,transparent 1px),linear-gradient(to bottom,var(--map-grid) 1px,transparent 1px);
  background-size:24px 24px; border:2px solid var(--map-frame);
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.2),inset 0 3px 16px var(--map-shadow),0 4px 16px rgba(0,0,0,.28); overflow:hidden; }
.sw-stage.scroll { overflow-y:auto; }
.sw-ovtop, .sw-ovbot { position:absolute; left:10px; right:10px; display:flex; align-items:center; justify-content:space-between; gap:8px; pointer-events:none; z-index:4; }
.sw-ovtop { top:9px; } .sw-ovbot { bottom:8px; }
.sw-stage.scroll .sw-ovtop { position:sticky; top:9px; margin:9px 10px 0; left:auto; right:auto; }
.sw-sign { pointer-events:auto; display:inline-flex; align-items:center; gap:7px; padding:4px 10px; border-radius:6px; background:var(--map-plate);
  border:1px solid var(--map-plate-border); color:var(--map-ink); font:700 11px var(--sw-mono); box-shadow:0 2px 8px var(--map-shadow);
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
.sw-sign i { width:9px; height:9px; border-radius:50%; flex:none; }
.sw-legend { pointer-events:auto; display:inline-flex; align-items:center; gap:10px; padding:4px 9px; border-radius:6px; background:var(--map-plate);
  border:1px solid var(--map-plate-border); color:var(--map-muted); font:600 10px var(--sw-mono); box-shadow:0 2px 8px var(--map-shadow); white-space:nowrap; }
.sw-legend span { display:inline-flex; align-items:center; gap:4px; }
.sw-leg-dot { width:7px; height:7px; border-radius:50%; border:2px solid var(--eng,#cc785c); background:var(--map-station); }
.sw-leg-pr { width:10px; height:10px; border-radius:50%; border:2px solid var(--sw-merged); background:var(--map-station); box-shadow:inset 0 0 0 2px var(--map-ink); }
.sw-leg-train { width:12px; height:5px; border-radius:3px; background:var(--eng,#cc785c); }
.sw-minibtn { pointer-events:auto; border:1px solid var(--map-plate-border); background:var(--map-plate); color:var(--map-ink); font:700 10.5px var(--sw-mono);
  padding:4px 9px; border-radius:6px; cursor:pointer; box-shadow:0 2px 8px var(--map-shadow); transition:transform .15s var(--sw-jelly); white-space:nowrap; flex:none; }
.sw-minibtn:hover { transform:translateY(-1px); }
.sw-svg { width:100%; height:100%; display:block; }
.sw-svg text { user-select:none; }
.sw-hit { cursor:pointer; }
.sw-hit:hover .sw-st { transform:scale(1.24); }
.sw-st { transform-box:fill-box; transform-origin:center; transition:transform .16s var(--sw-jelly); }
.sw-flow { animation:sw-dash 1.4s linear infinite; }
.sw-svg .sw-line:hover { opacity:1 !important; }

.sw-dock { flex:1; min-height:0; border-top:1px solid var(--sw-line); background:var(--sw-foot); display:flex; flex-direction:column; overflow:hidden; }
.sw-ihead { padding:8px 12px; border-bottom:1px solid var(--sw-line-soft); display:flex; align-items:center; gap:8px; min-width:0;
  background:linear-gradient(90deg,color-mix(in srgb,var(--eng,#cc785c) 9%,transparent),transparent 60%); }
.sw-code { font:800 10.5px var(--sw-mono); padding:2px 7px; border-radius:4px; color:#111; flex:none; }
.sw-ititle { font:700 12.5px var(--sw-sans); color:var(--sw-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex:1; min-width:0; }
.sw-isha { font:600 11px var(--sw-mono); color:var(--sw-ink3); flex:none; }
.sw-idelta { font:700 11px var(--sw-mono); flex:none; display:inline-flex; gap:5px; }
.sw-a { color:var(--sw-run); } .sw-r { color:var(--sw-err); }
.sw-ibody { flex:1; min-height:0; overflow-y:auto; padding:8px 12px 9px; display:flex; flex-direction:column; gap:7px; }
.sw-prcard { border:1px solid color-mix(in srgb,var(--sw-merged) 36%,transparent); border-radius:8px; padding:7px 10px; display:flex; flex-direction:column; gap:5px;
  background:linear-gradient(135deg,color-mix(in srgb,var(--sw-merged) 13%,transparent),var(--sw-card)); }
.sw-prcard.err { border-color:color-mix(in srgb,var(--sw-err) 45%,transparent); background:linear-gradient(135deg,color-mix(in srgb,var(--sw-err) 15%,transparent),var(--sw-card)); }
.sw-prhead { display:flex; align-items:center; gap:7px; min-width:0; }
.sw-prhead b { font:700 11.8px var(--sw-mono); color:var(--sw-ink); flex:none; }
.sw-prhead span { font:500 11.5px var(--sw-sans); color:var(--sw-ink2); flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sw-checks { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.sw-check { all:unset; display:inline-flex; align-items:center; gap:5px; font:600 10.5px var(--sw-mono); color:var(--sw-ink2);
  background:color-mix(in srgb,var(--sw-void) 45%,transparent); padding:2px 7px; border-radius:4px; cursor:pointer; }
.sw-check:hover { color:var(--sw-ink); }
.sw-light { width:7px; height:7px; border-radius:50%; flex:none; }
.sw-light.pass { background:var(--sw-run); box-shadow:0 0 6px var(--sw-run); }
.sw-light.pending { background:var(--sw-wait); animation:sw-pulse 1.2s infinite; }
.sw-light.fail { background:var(--sw-err); box-shadow:0 0 6px var(--sw-err); }
.sw-light.skipped { background:var(--sw-idle); }
.sw-prlink { margin-left:auto; border:1px solid color-mix(in srgb,var(--sw-merged) 58%,transparent); background:color-mix(in srgb,var(--sw-merged) 22%,transparent);
  color:var(--sw-merged-ink); font:700 10.5px var(--sw-mono); padding:3px 9px; border-radius:5px; cursor:pointer; text-decoration:none; transition:all .15s; }
.sw-prlink:hover { background:var(--sw-merged); color:#111; }
.sw-fhead { font:700 10px var(--sw-mono); color:var(--sw-ink3); letter-spacing:.06em; text-transform:uppercase; padding:2px 2px 0; }
.sw-files { display:flex; flex-direction:column; gap:4px; }
.sw-file { all:unset; box-sizing:border-box; display:grid; grid-template-columns:1fr auto 74px; align-items:center; gap:9px; padding:4px 8px; border-radius:6px;
  background:var(--sw-card); border:1px solid var(--sw-line-soft); font:500 11px var(--sw-mono); cursor:pointer; transition:border-color .14s, background .14s; }
.sw-file:hover, .sw-file:focus-visible { border-color:var(--sw-line-strong); background:var(--sw-inset); }
.sw-fpath { color:var(--sw-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; direction:rtl; text-align:left; }
.sw-fstat { color:var(--sw-ink3); font-size:10.5px; white-space:nowrap; }
.sw-fstat .sw-a { margin-right:4px; }
.sw-dbar { height:6px; border-radius:3px; overflow:hidden; background:var(--sw-void); display:flex; }
.sw-dbar .sw-a { background:var(--sw-run); } .sw-dbar .sw-r { background:var(--sw-err); }
.sw-dlog { border-top:1px solid var(--sw-line-soft); background:var(--sw-well); padding:5px 12px; display:flex; flex-direction:column; gap:3px; flex:none; }
.sw-drow { all:unset; display:flex; align-items:center; gap:7px; font:500 10.5px var(--sw-mono); color:var(--sw-ink3); cursor:pointer; white-space:nowrap; overflow:hidden; min-width:0; }
.sw-drow:hover, .sw-drow:focus-visible { color:var(--sw-ink); }
.sw-drow > span:last-child { overflow:hidden; text-overflow:ellipsis; min-width:0; }
.sw-dtm { color:var(--sw-ink3); opacity:.75; flex:none; }
.sw-dtag { font-weight:800; padding:0 5px; border-radius:3px; color:#111; font-size:9.5px; flex:none; }
.sw-host { flex:1; min-height:0; display:flex; flex-direction:column; overflow:hidden; }
.sw-host > * { flex:1; min-height:0; }
`
