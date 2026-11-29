/** The phone: the bars above both panes, thumb-sized list controls, and the lanes scrolling sideways in their box. */
export const CSS_PHONE = `
.swl-ph-top { display:flex; flex-direction:column; gap:6px; padding:8px 8px 6px; font-family:var(--sw-sans); }
.swl-ph-bar { margin:0; height:44px; gap:8px; padding:0 6px 0 10px; }
.swl-ph-icon { height:40px; min-width:40px; justify-content:center; padding:0 10px; }
.swl-ph-nav { position:relative; display:grid; grid-template-columns:1.35fr 1fr 1fr 44px; gap:4px; padding:4px; background:var(--sw-panel); border:1px solid var(--sw-line); border-radius:9px; }
.swl-ph-tab { all:unset; box-sizing:border-box; min-height:40px; display:grid; place-items:center; border-radius:6px; font:600 12px/1 var(--sw-mono); color:var(--sw-muted); cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.swl-ph-tab[aria-pressed="true"], .swl-ph-tab[aria-expanded="true"] { background:var(--sw-thumb); color:var(--sw-ink); box-shadow:inset 0 1px 0 rgba(255,250,240,.08); }
[data-swl="light"] .swl-ph-tab[aria-pressed="true"] { box-shadow:0 1px 2px rgba(0,0,0,.08); }
.swl-ph-tab:disabled, .swl-stab:disabled { opacity:.4; cursor:default; }
.swl-ph-tab:focus-visible { outline:1px solid var(--sw-eng); }
.swl-ph-more { font-size:16px; }
.swl-ph-scrim { all:unset; position:fixed; inset:0; z-index:99; }
.swl-ph-menu { position:fixed; top:112px; right:8px; z-index:100; width:220px; max-height:60vh; overflow-y:auto; padding:6px; display:flex; flex-direction:column; background:var(--sw-elev); border:1px solid var(--sw-line-strong); border-radius:10px; box-shadow:var(--sw-shadow); }
.swl-ph-menu button { all:unset; box-sizing:border-box; min-height:40px; padding:0 10px; display:flex; align-items:center; gap:8px; border-radius:6px; font:500 12.5px/1.2 var(--sw-sans); color:var(--sw-soft); cursor:pointer; }
.swl-ph-menu button:hover, .swl-ph-menu button[aria-current="true"] { background:var(--sw-hover); color:var(--sw-ink); }
.swl-ph-menu hr { border:0; border-top:1px solid var(--sw-line); margin:4px 2px; }
.swl-sbadge-inline { margin-left:auto; min-width:16px; height:16px; padding:0 4px; border-radius:999px; background:var(--sw-wait); color:#151412; font:800 10px/16px var(--sw-mono); text-align:center; }
.swl-ph-page { display:flex; align-items:center; gap:10px; padding:0 10px; min-height:44px; border-bottom:1px solid var(--sw-line); font:600 13px/1.2 var(--sw-sans); color:var(--sw-ink); }
.swl-ph-back { all:unset; cursor:pointer; min-height:40px; display:flex; align-items:center; font:600 12px/1 var(--sw-mono); color:var(--sw-muted); }
.swl-ph .swl-rhead { padding:8px 10px; }
.swl-ph .swl-search, .swl-ph .swl-new { height:40px; }
.swl-ph .swl-new { line-height:40px; }
.swl-ph .swl-search input { font-size:14px; }
.swl-ph .swl-seg-btn { min-height:36px; display:grid; place-items:center; font-size:11.5px; }
.swl-ph .swl-ws { min-height:40px; padding-top:6px; padding-bottom:0; }
.swl-ph .swl-ws-add { opacity:1; width:40px; height:40px; }
.swl-ph .swl-ticket { min-height:44px; }
.swl-ph .swl-ttitle { font-size:13px; }
.swl-ph .swl-tsub { font-size:10.5px; }
.swl-ph .swl-st { font-size:10.5px; padding:3px 7px; }
.swl-ph-foot { margin:0; }
.swl-ph-foot .swl-quota { min-height:28px; }

/* the lanes tab: one box that scrolls both ways; labels and the ruler stay put */
.swl-stage.swl-narrow .swl-shead { padding:7px 10px; }
.swl-stage.swl-narrow .swl-sctl { margin-left:0; width:100%; }
.swl-stage.swl-narrow .swl-stab, .swl-stage.swl-narrow .swl-seg2 button { min-height:30px; display:inline-flex; align-items:center; }
.swl-stage.swl-narrow .swl-swim { --gutter:118px; overflow:auto; overscroll-behavior-x:contain; }
.swl-stage.swl-narrow .swl-ruler, .swl-stage.swl-narrow .swl-linner { min-width:640px; }
.swl-stage.swl-narrow .swl-lscroll { flex:none; overflow:visible; }
.swl-stage.swl-narrow .swl-ruler { position:sticky; top:0; z-index:8; background:var(--sw-stage); }
.swl-stage.swl-narrow .swl-gutter, .swl-stage.swl-narrow .swl-llabel, .swl-stage.swl-narrow .swl-wsdiv .n { position:sticky; left:0; z-index:7; background:var(--sw-stage); }
.swl-stage.swl-narrow .swl-lane[aria-current="true"] .swl-llabel { background:color-mix(in srgb, var(--sw-eng) 12%, var(--sw-stage)); }
.swl-stage.swl-narrow .swl-seis-meta { width:112px; }
.swl-stage.swl-narrow .swl-seis-label { font-size:8.4px; white-space:nowrap; }
.swl-stage.swl-narrow .swl-seis-stats { font-size:10.5px; white-space:nowrap; }
.swl-stage.swl-narrow .swl-clock { display:none; }
`
