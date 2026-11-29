/** The phone: the stacked control-room bar, the pane switcher, the list's foot and the line-map pane. */
export const CSS_PHONE = `
.sw-phtop { display:flex; flex-direction:column; flex:none; background:linear-gradient(180deg,var(--sw-top-a),var(--sw-top-b)); border-bottom:1px solid var(--sw-line); }
.sw-phbar { display:flex; align-items:center; gap:8px; padding:7px 10px 6px; min-width:0; }
.sw-phbar .sw-brand { min-width:0; flex:1; }
.sw-phbar .sw-brand-text { min-width:0; }
.sw-phbar .sw-brand-sub { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sw-phbar .sw-btn { height:40px; min-width:40px; justify-content:center; padding:0 9px; }
.sw-phbar .sw-clock { padding:4px 7px; font-size:11.5px; }
.sw-phtop .sw-led { margin:0 10px 7px; min-width:0; flex:none; height:30px; }
.sw-switch { display:flex; gap:6px; padding:0 10px 9px; }
.sw-switch .sw-sig { flex:1; justify-content:center; min-height:40px; border-radius:10px; font-size:12px; }
.sw-switch .sw-sig:disabled { opacity:.45; cursor:default; transform:none; }

.sw-phhead { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 10px; border-bottom:1px solid var(--sw-line-soft); background:var(--sw-rail); min-width:0; }
.sw-phback { min-height:40px; padding:0 12px; border-radius:8px; border:1px solid var(--sw-line); background:var(--sw-card); color:var(--sw-ink2); font:700 12px var(--sw-mono); cursor:pointer; flex:none; }
.sw-phtitle { flex:1; min-width:0; font:600 12.5px var(--sw-sans); color:var(--sw-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sw-phmore { min-height:40px; max-width:130px; border-radius:8px; border:1px solid var(--sw-line); background:var(--sw-card); color:var(--sw-ink2);
  font:600 11.5px var(--sw-mono); padding:0 8px; flex:none; }

.sw-phfoot { border-top:1px solid var(--sw-line); background:var(--sw-foot); padding:8px 12px 10px; display:flex; flex-direction:column; gap:6px; }
.sw-phfoot .sw-power { grid-template-columns:86px 1fr 84px; }
.sw-phlinks { display:flex; gap:6px; }
.sw-phlinks button { flex:1; min-height:40px; border-radius:8px; border:1px solid var(--sw-line); background:var(--sw-card); color:var(--sw-ink2);
  font:600 11.5px var(--sw-mono); cursor:pointer; white-space:nowrap; }
.sw-phlinks button:hover { color:var(--sw-ink); border-color:var(--sw-line-strong); }
.sw.ph .sw-zone { min-height:40px; }
.sw.ph .sw-zadd { min-width:40px; min-height:40px; display:grid; place-items:center; }

.sw-mappane { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; background:var(--sw-rail); contain:inline-size; }
.sw-mappane .sw-stagewrap { flex:none; min-height:0; padding:10px 10px 6px; }
.sw-mappane .sw-stage { aspect-ratio:596/440; flex:none; }
.sw-mappane .sw-ovtop { top:6px; left:6px; right:6px; }
.sw-mappane .sw-sign { padding:3px 7px; font-size:10px; }
.sw-mappane .sw-minibtn { min-height:30px; font-size:10px; padding:3px 7px; }
.sw-mappane .sw-legend { margin:0 10px 8px; flex-wrap:wrap; row-gap:3px; white-space:normal; align-self:flex-start; }
.sw-mappane .sw-dock { flex:none; min-height:0; overflow:visible; }
.sw-mappane .sw-ibody { overflow:visible; }
.sw-mappane .sw-file:disabled { cursor:default; }
.sw-phsearch { padding:6px 10px 8px; background:var(--sw-rail); border-bottom:1px solid var(--sw-line-soft); }
.sw-phsearch [data-tp-part="search"] { width:100%; min-height:40px; border-radius:8px; border:1px solid var(--sw-line); background:var(--sw-well);
  color:var(--sw-ink); font:12px var(--sw-mono); padding:0 10px; }
.sw-phsearch [data-tp-part="search"]:focus { border-color:#cc785c; outline:none; }
`
