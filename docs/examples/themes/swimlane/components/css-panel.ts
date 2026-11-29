/** Centre (header, cards transcript, composer, footer) and the right column (tabs, lanes, wave, stream). */
export const CSS_PANEL = `
/* ---------- centre ---------- */
.swl-thead { position:relative; flex:none; display:flex; align-items:center; gap:8px; padding:9px 12px; border-bottom:1px solid var(--sw-line); background:var(--sw-head); font-family:var(--sw-sans); min-width:0; }
.swl-aurora { position:absolute; left:0; right:0; bottom:-1px; height:2px; background:linear-gradient(90deg, transparent, var(--sw-eng), var(--sw-wait), transparent); background-size:200% 100%; animation:swl-aurora 2.6s linear infinite; opacity:.85; pointer-events:none; }
.swl-aurora.waiting { background:linear-gradient(90deg, transparent, var(--sw-wait), #fff2be, transparent); background-size:200% 100%; }
.swl-aurora.error { background:linear-gradient(90deg, transparent, var(--sw-error), #ff9ea2, transparent); background-size:200% 100%; }
.swl-aurora.idle { opacity:.15; animation:none; }
.swl-aurora.done { background:linear-gradient(90deg, transparent, var(--sw-merged), transparent); opacity:.5; animation:none; }
@keyframes swl-aurora { 0% { background-position:200% 0; } 100% { background-position:-200% 0; } }
.swl-teng { width:22px; height:22px; border-radius:6px; flex:none; display:grid; place-items:center; background:var(--sw-eng); color:var(--sw-on-color); font:800 11px/1 var(--sw-mono); }
.swl-ttl-wrap { flex:1; min-width:0; }
.swl-ttl { font-size:13px; font-weight:640; color:var(--sw-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; line-height:1.4; }
.swl-tmeta { display:flex; align-items:center; gap:6px; font:400 10.5px/1.4 var(--sw-mono); color:var(--sw-muted); margin-top:1px; min-width:0; white-space:nowrap; }
.swl-wt { color:color-mix(in srgb, var(--sw-eng) 85%, var(--sw-ink)); overflow:hidden; text-overflow:ellipsis; flex:none; max-width:120px; }
.swl-branch { color:var(--sw-soft); background:color-mix(in srgb, var(--sw-ink) 5%, transparent); border:1px solid var(--sw-line); padding:0 5px; border-radius:4px; max-width:175px; overflow:hidden; text-overflow:ellipsis; }
.swl-model { overflow:hidden; text-overflow:ellipsis; }
.swl-tabs { display:flex; gap:3px; flex:none; max-width:30%; overflow:hidden; }
.swl-tabs button { all:unset; cursor:pointer; padding:2px 6px; border-radius:5px; font:500 10px/1.3 var(--sw-mono); color:var(--sw-muted); border:1px solid transparent; white-space:nowrap; max-width:90px; overflow:hidden; text-overflow:ellipsis; }
.swl-tabs button[aria-pressed="true"] { color:var(--sw-ink); border-color:var(--sw-line); background:var(--sw-hover); }
.swl-centre { flex:1; min-height:0; min-width:0; display:flex; flex-direction:column; background:var(--sw-body); font-family:var(--sw-sans); }
.swl-centre > .swl-term { flex:1; min-height:0; display:flex; }
.swl-tbody { flex:1; overflow-y:auto; padding:12px 14px; font:400 12px/1.62 var(--sw-mono); color:var(--sw-ink); background:radial-gradient(400px 200px at 50% 0%, color-mix(in srgb, var(--sw-eng) 4.5%, transparent), transparent 70%), var(--sw-body); user-select:text; scrollbar-width:thin; }
.swl-entry { margin-bottom:10px; padding:4px 6px; border-radius:6px; border:1px solid transparent; }
.swl-prompt { color:var(--sw-ink); background:color-mix(in srgb, var(--sw-ink) 3.5%, transparent); border:1px solid var(--sw-line); border-left:2px solid var(--sw-gemini); padding:7px 10px; border-radius:7px; font:400 12.5px/1.6 var(--sw-sans); white-space:pre-wrap; word-break:break-word; }
.swl-prompt .caret { font-family:var(--sw-mono); color:var(--sw-gemini); font-weight:700; margin-right:6px; }
.swl-tool { display:flex; align-items:baseline; gap:7px; font-size:11.5px; min-width:0; }
.swl-tool .tdot { width:7px; height:7px; border-radius:50%; flex:none; transform:translateY(-1px); background:var(--k); }
.swl-tool .tverb { font-weight:700; color:var(--k); flex:none; }
.swl-tool .targ { color:var(--sw-soft); background:color-mix(in srgb, var(--k) 10%, transparent); border:1px solid color-mix(in srgb, var(--k) 18%, transparent); padding:0 5px; border-radius:4px; font-size:11px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.swl-tool .tdur { margin-left:auto; color:var(--sw-subtle); font-size:10.5px; white-space:nowrap; padding-left:6px; }
.swl-tool.failed .targ { color:var(--sw-err-ink); border-color:color-mix(in srgb, var(--sw-error) 44%, transparent); background:color-mix(in srgb, var(--sw-error) 10%, transparent); }
.swl-diff { margin-top:6px; border-radius:7px; border:1px solid var(--sw-line); overflow:hidden; background:var(--sw-deep); font-size:11px; line-height:1.55; }
.swl-diff-head { display:flex; justify-content:space-between; gap:8px; padding:4px 9px; background:var(--sw-elev); border-bottom:1px solid var(--sw-line); color:var(--sw-soft); font-size:10.5px; }
.swl-diff-head span:first-child { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.swl-dl { padding:0 9px; white-space:pre-wrap; word-break:break-all; }
.swl-dl.add { background:color-mix(in srgb, var(--sw-success) 11%, transparent); color:var(--sw-add-ink); }
.swl-dl.rem { background:color-mix(in srgb, var(--sw-error) 11%, transparent); color:var(--sw-rem-ink); }
.swl-dl.more { color:var(--sw-subtle); }
.swl-think { color:var(--sw-muted); font-size:11px; display:flex; align-items:flex-start; gap:6px; padding:4px 8px; border-radius:6px; background:color-mix(in srgb, var(--sw-think) 6.5%, transparent); border:1px dashed color-mix(in srgb, var(--sw-think) 24%, transparent); }
.swl-think .spark { color:var(--sw-think); flex:none; }
.swl-think span:last-child { overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow-wrap:anywhere; }
.swl-err { margin-top:6px; border:1px solid color-mix(in srgb, var(--sw-error) 42%, transparent); background:color-mix(in srgb, var(--sw-error) 9%, transparent); border-radius:7px; padding:6px 9px; color:var(--sw-err-ink); font-size:11px; white-space:pre-wrap; overflow-wrap:anywhere; max-height:110px; overflow:hidden; }
.swl-narrow-switch { display:flex; justify-content:flex-end; padding:6px 10px 0; }
.swl-note { color:var(--sw-subtle); font-size:10.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.swl-msg { color:var(--sw-ink); font:400 12px/1.6 var(--sw-mono); white-space:pre-wrap; word-break:break-word; }
.swl-msg b { font-weight:700; color:var(--sw-ink); }
.swl-msg code { background:color-mix(in srgb, var(--sw-read) 12%, transparent); color:var(--sw-code); padding:1px 5px; border-radius:4px; font-size:11px; }
.swl-live-line { color:var(--sw-success); font-size:11.5px; display:flex; align-items:center; gap:7px; }
.swl-empty { padding:28px 12px; text-align:center; color:var(--sw-subtle); font:400 11px/1.5 var(--sw-mono); }
.swl-dock { margin:0 10px 8px; padding:8px 10px; border-radius:9px; background:linear-gradient(135deg, color-mix(in srgb, var(--sw-wait) 15%, transparent), color-mix(in srgb, var(--sw-bash) 7%, transparent)); border:1px solid color-mix(in srgb, var(--sw-wait) 44%, transparent); display:flex; flex-direction:column; gap:7px; animation:swl-slide .25s var(--sw-jelly); }
.swl-dock-top { display:flex; align-items:flex-start; gap:7px; font-size:11.5px; color:var(--sw-wait-ink); font-weight:600; }
.swl-dock-top span:last-child { overflow:hidden; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; }
.swl-dock-actions { display:flex; flex-wrap:wrap; gap:6px; }
.swl-dock-input { all:unset; flex:1; min-width:120px; box-sizing:border-box; padding:4px 9px; border-radius:6px; border:1px solid color-mix(in srgb, var(--sw-wait) 42%, transparent); background:color-mix(in srgb, var(--sw-body) 85%, transparent); color:var(--sw-ink); font:400 11px/1.3 var(--sw-mono); }
.swl-dock-btn.rec { border-color:var(--sw-wait); font-weight:700; }
.swl-dock-btn { all:unset; align-self:flex-start; cursor:pointer; border:1px solid color-mix(in srgb, var(--sw-wait) 42%, transparent); background:color-mix(in srgb, var(--sw-body) 85%, transparent); color:var(--sw-wait-ink); font:400 11px/1.3 var(--sw-mono); padding:4px 9px; border-radius:6px; }
.swl-dock-btn:hover { background:var(--sw-wait); color:#151412; }
.swl-composer { display:flex; align-items:center; gap:8px; margin:0 10px 8px; padding:6px 10px; border-radius:8px; background:var(--sw-elev); border:1px solid var(--sw-line); }
.swl-composer:focus-within { border-color:color-mix(in srgb, var(--sw-eng) 58%, transparent); }
.swl-composer .p { font:700 12px/1 var(--sw-mono); color:var(--sw-eng); }
.swl-composer input { all:unset; flex:1; min-width:0; color:var(--sw-ink); font:400 12px/1.4 var(--sw-mono); }
.swl-composer input::placeholder { color:var(--sw-subtle); }
.swl-send { all:unset; cursor:pointer; background:color-mix(in srgb, var(--sw-eng) 24%, var(--sw-inset)); color:var(--sw-ink); font:600 10.5px/1.3 var(--sw-mono); padding:3px 8px; border-radius:5px; white-space:nowrap; }
.swl-send:hover { background:var(--sw-eng); color:var(--sw-on-color); }
.swl-tfoot { flex:none; border-top:1px solid var(--sw-line); background:var(--sw-foot); padding:6px 10px; display:flex; flex-direction:column; gap:5px; font:400 10.5px/1.3 var(--sw-mono); min-width:0; }
.swl-tfoot-top { display:flex; align-items:center; gap:10px; color:var(--sw-muted); white-space:nowrap; min-width:0; }
.swl-tfoot-top .eng { color:var(--sw-eng); font-weight:700; overflow:hidden; text-overflow:ellipsis; }
.swl-ctx { display:flex; align-items:center; gap:5px; margin-left:auto; }
.swl-ctx .bar { width:64px; height:4px; border-radius:99px; background:color-mix(in srgb, var(--sw-ink) 8%, transparent); overflow:hidden; }
.swl-ctx .bar i { display:block; height:100%; background:linear-gradient(90deg, var(--sw-claude), var(--sw-wait)); }
.swl-crew { display:flex; align-items:center; gap:5px; overflow-x:auto; scrollbar-width:none; -webkit-mask-image:linear-gradient(90deg,#000 88%,transparent); mask-image:linear-gradient(90deg,#000 88%,transparent); padding-right:18px; }
.swl-crew-pill { all:unset; flex:none; cursor:pointer; display:inline-flex; align-items:center; gap:5px; padding:2px 7px; border-radius:999px; background:color-mix(in srgb, var(--sw-ink) 3.5%, transparent); border:1px solid var(--sw-line); color:var(--sw-soft); font-size:10px; max-width:150px; }
.swl-crew-pill span:nth-child(2) { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.swl-crew-pill:hover { border-color:var(--sw-line-strong); color:var(--sw-ink); }
.swl-crew-pill[aria-current="true"] { border-color:color-mix(in srgb, var(--sw-eng) 58%, transparent); background:color-mix(in srgb, var(--sw-eng) 15%, var(--sw-elev)); color:var(--sw-ink); }
.swl-narrow .swl-tbody { padding:10px 10px; overflow-x:hidden; }
.swl-msg, .swl-prompt { overflow-wrap:anywhere; }
.swl-narrow .swl-tool { flex-wrap:wrap; }
.swl-narrow .swl-tool .targ { white-space:normal; word-break:break-all; }

/* ---------- right column ---------- */
.swl-stage { flex:1; min-height:0; min-width:0; display:flex; flex-direction:column; background-color:var(--sw-stage); background-image:radial-gradient(var(--sw-dot) 1px, transparent 1px); background-size:16px 16px; font-family:var(--sw-sans); border-radius:inherit; overflow:hidden; }
.swl-shead { flex:none; display:flex; align-items:center; gap:8px; padding:7px 12px; background:var(--sw-head); border-bottom:1px solid var(--sw-line); flex-wrap:wrap; }
.swl-stabs { display:inline-flex; padding:2px; border-radius:8px; background:var(--sw-deep); border:1px solid var(--sw-line); flex-wrap:wrap; }
.swl-stab { all:unset; cursor:pointer; display:inline-flex; align-items:center; gap:5px; padding:4px 10px; border-radius:6px; font:600 11px/1.3 var(--sw-mono); color:var(--sw-muted); }
.swl-stab:hover { color:var(--sw-ink); }
.swl-stab[aria-pressed="true"] { background:var(--sw-thumb); color:var(--sw-ink); box-shadow:inset 0 1px 0 rgba(255,250,240,.08); }
[data-swl="light"] .swl-stab[aria-pressed="true"] { box-shadow:0 1px 2px rgba(0,0,0,.08); }
.swl-stab .g { color:var(--sw-success); font-size:10px; }
.swl-sctl { margin-left:auto; display:flex; align-items:center; gap:6px; }
.swl-arcs-btn { height:25px; padding:0 8px; border-color:color-mix(in srgb, var(--sw-think) 48%, transparent); color:var(--sw-think); }
.swl-arcs-btn[aria-pressed="false"] { opacity:.55; }
.swl-live { all:unset; cursor:pointer; display:inline-flex; align-items:center; gap:5px; height:25px; padding:0 9px; border-radius:7px; box-sizing:border-box; border:1px solid color-mix(in srgb, var(--sw-success) 38%, transparent); background:color-mix(in srgb, var(--sw-success) 12%, transparent); color:var(--sw-success); font:700 10.5px/1 var(--sw-mono); }
.swl-live.paused { border-color:color-mix(in srgb, var(--sw-wait) 45%, transparent); background:color-mix(in srgb, var(--sw-wait) 12%, transparent); color:var(--sw-wait); }
.swl-live i { width:6px; height:6px; border-radius:50%; background:currentColor; animation:swl-blink 1.2s ease-in-out infinite; }
.swl-live.paused i { animation:none; opacity:.7; }
@keyframes swl-blink { 0%,100% { opacity:1; transform:scale(1); } 50% { opacity:.35; transform:scale(.8); } }
.swl-legend { flex:none; display:flex; align-items:center; gap:5px; padding:5px 12px; background:color-mix(in srgb, var(--sw-stage) 90%, transparent); border-bottom:1px solid var(--sw-line); font:400 10.5px/1.3 var(--sw-mono); overflow-x:auto; scrollbar-width:none; }
.swl-leg { all:unset; cursor:pointer; display:inline-flex; align-items:center; gap:5px; padding:2px 7px; border-radius:5px; border:1px solid transparent; color:var(--sw-soft); white-space:nowrap; }
.swl-leg:hover { background:var(--sw-hover); color:var(--sw-ink); }
.swl-leg[aria-pressed="true"] { background:color-mix(in srgb, var(--sw-ink) 9%, transparent); border-color:var(--sw-line-strong); color:var(--sw-ink); }
.swl-leg i { width:8px; height:8px; border-radius:2.5px; }
.swl-clock { margin-left:auto; color:var(--sw-soft); font-variant-numeric:tabular-nums; padding-left:8px; white-space:nowrap; }
.swl-clock b { color:var(--sw-wait); font-weight:700; }
.swl-swim { --gutter:158px; flex:1; min-height:0; display:flex; flex-direction:column; position:relative; overflow:hidden; }
.swl-ruler { display:flex; height:26px; flex:none; background:color-mix(in srgb, var(--sw-stage) 95%, transparent); border-bottom:1px solid var(--sw-line); font:400 9.8px/1 var(--sw-mono); color:var(--sw-muted); }
.swl-gutter { width:var(--gutter); flex:none; display:flex; align-items:center; justify-content:space-between; padding:0 10px; border-right:1px solid var(--sw-line); color:var(--sw-subtle); font-weight:700; letter-spacing:.08em; }
.swl-rtrack { flex:1; position:relative; overflow:hidden; }
.swl-tick { position:absolute; top:0; bottom:0; border-left:1px solid var(--sw-line); padding:8px 0 0 5px; font-variant-numeric:tabular-nums; white-space:nowrap; }
.swl-nowpill { position:absolute; left:96.5%; transform:translateX(-50%); top:5px; padding:2px 6px; border-radius:4px; background:color-mix(in srgb, var(--sw-eng) 26%, var(--sw-elev)); border:1px solid color-mix(in srgb, var(--sw-eng) 68%, transparent); color:var(--sw-ink); font-weight:800; font-size:9px; letter-spacing:.06em; box-shadow:0 0 10px color-mix(in srgb, var(--sw-eng) 35%, transparent); }
.swl-lscroll { flex:1; overflow-y:auto; position:relative; scrollbar-width:thin; }
.swl-linner { position:relative; min-height:100%; }
.swl-wsdiv { display:flex; align-items:center; height:19px; background:color-mix(in srgb, var(--sw-ink) 2.4%, transparent); border-bottom:1px solid var(--sw-line); font:700 9px/1 var(--sw-mono); letter-spacing:.1em; text-transform:uppercase; color:var(--sw-subtle); }
.swl-wsdiv .n { width:var(--gutter); flex:none; padding:0 10px; border-right:1px solid var(--sw-line); height:100%; display:flex; align-items:center; gap:6px; overflow:hidden; white-space:nowrap; }
.swl-wsdiv .f { flex:1; padding-left:10px; color:color-mix(in srgb, var(--sw-muted) 60%, transparent); font-weight:500; letter-spacing:.03em; text-transform:none; }
.swl-lane { --sw-eng:var(--sw-claude); display:flex; height:36px; border-bottom:1px solid color-mix(in srgb, var(--sw-ink) 5.5%, transparent); position:relative; cursor:pointer; }
.swl-lane:hover { background:color-mix(in srgb, var(--sw-ink) 3.8%, transparent); }
.swl-lane[aria-current="true"] { background:linear-gradient(90deg, color-mix(in srgb, var(--sw-eng) 16%, transparent), color-mix(in srgb, var(--sw-eng) 5%, transparent) 62%, transparent); }
.swl-lane[aria-current="true"]::after { content:""; position:absolute; left:0; top:0; bottom:0; width:3px; background:var(--sw-eng); box-shadow:0 0 10px var(--sw-eng); }
.swl-llabel { all:unset; box-sizing:border-box; cursor:pointer; width:var(--gutter); flex:none; display:flex; align-items:center; gap:7px; padding:0 8px 0 10px; border-right:1px solid var(--sw-line); min-width:0; background:color-mix(in srgb, var(--sw-stage) 64%, transparent); }
.swl-lane[aria-current="true"] .swl-llabel { background:color-mix(in srgb, var(--sw-eng) 12%, var(--sw-stage)); }
.swl-llabel:focus-visible { outline:1px solid var(--sw-eng); outline-offset:-1px; }
.swl-ldot { width:7px; height:7px; border-radius:2.5px; background:var(--sw-eng); flex:none; }
.swl-ltext { flex:1; min-width:0; }
.swl-lname { font-size:11px; font-weight:580; color:var(--sw-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; line-height:1.25; }
.swl-lwt { font:400 9.2px/1.2 var(--sw-mono); color:var(--sw-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.swl-lico { flex:none; font:700 10px/1 var(--sw-mono); }
.swl-ltrack { flex:1; position:relative; overflow:hidden; }
.swl-grid { position:absolute; top:0; bottom:0; width:1px; background:color-mix(in srgb, var(--sw-ink) 4.5%, transparent); pointer-events:none; }
.swl-blk { all:unset; box-sizing:border-box; position:absolute; top:6px; height:24px; border-radius:6px; display:flex; align-items:center; gap:4px; padding:0 6px; font:600 9.8px/1 var(--sw-mono); cursor:pointer; overflow:hidden; min-width:14px; box-shadow:inset 0 1px 0 rgba(255,255,255,.14), 0 2px 6px rgba(0,0,0,.22); transition:transform .15s var(--sw-jelly), filter .15s ease, opacity .2s ease; z-index:2; background:linear-gradient(180deg, color-mix(in srgb, var(--k) 32%, transparent), color-mix(in srgb, var(--k) 15%, transparent)); border:1px solid color-mix(in srgb, var(--k) 58%, transparent); color:var(--ki); }
[data-swl="light"] .swl-blk { box-shadow:inset 0 1px 0 rgba(255,255,255,.6), 0 1px 3px rgba(0,0,0,.08); }
.swl-blk:hover, .swl-blk:focus-visible { transform:translateY(-1px) scaleY(1.06); filter:brightness(1.18); z-index:6; }
.swl-blk.dim { opacity:.16; }
.swl-blk .g { flex:none; font-size:9px; opacity:.85; }
.swl-blk .t { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.swl-blk.k-think { border-style:dashed; background:linear-gradient(180deg, color-mix(in srgb, var(--k) 24%, transparent), color-mix(in srgb, var(--k) 10%, transparent)); }
.swl-blk.k-wait { background:repeating-linear-gradient(-55deg, color-mix(in srgb, var(--sw-wait) 38%, transparent) 0 6px, color-mix(in srgb, var(--sw-wait) 20%, transparent) 6px 12px); border:1px solid color-mix(in srgb, var(--sw-wait) 88%, transparent); box-shadow:0 0 14px color-mix(in srgb, var(--sw-wait) 26%, transparent); }
.swl-blk.k-failed { background:repeating-linear-gradient(-55deg, color-mix(in srgb, var(--sw-error) 40%, transparent) 0 5px, color-mix(in srgb, var(--sw-error) 20%, transparent) 5px 10px); border:1px solid color-mix(in srgb, var(--sw-error) 88%, transparent); box-shadow:0 0 12px color-mix(in srgb, var(--sw-error) 28%, transparent); }
.swl-blk.live::before { content:""; position:absolute; inset:0; background:linear-gradient(90deg, transparent, rgba(255,255,255,.2) 50%, transparent); background-size:200% 100%; animation:swl-shimmer 1.8s linear infinite; pointer-events:none; }
@keyframes swl-shimmer { 0% { background-position:200% 0; } 100% { background-position:-200% 0; } }
.swl-spark { position:absolute; top:50%; transform:translate(-50%,-50%); width:6px; height:14px; border-radius:99px; background:#fff; box-shadow:0 0 10px #fff, 0 0 16px var(--k); pointer-events:none; z-index:6; }
.swl-sonar { position:absolute; top:50%; transform:translate(-50%,-50%); width:10px; height:10px; border-radius:50%; background:var(--sw-wait); box-shadow:0 0 12px var(--sw-wait); pointer-events:none; z-index:6; }
.swl-sonar::after { content:""; position:absolute; inset:-7px; border-radius:50%; border:1.5px solid var(--sw-wait); animation:swl-sonar 1.9s ease-out infinite; }
@keyframes swl-sonar { 0% { transform:scale(.45); opacity:.95; } 100% { transform:scale(1.65); opacity:0; } }
.swl-arcs { position:absolute; top:0; left:var(--gutter); width:calc(100% - var(--gutter)); height:100%; pointer-events:none; z-index:4; overflow:visible; }
.swl-more-lanes { all:unset; box-sizing:border-box; display:flex; align-items:center; width:100%; height:28px; padding:0 10px; border-bottom:1px solid var(--sw-line); font:600 10px/1 var(--sw-mono); letter-spacing:.06em; color:var(--sw-muted); background:color-mix(in srgb, var(--sw-ink) 2.4%, transparent); cursor:pointer; position:relative; z-index:6; }
.swl-more-lanes:hover { color:var(--sw-ink); }
.swl-now { position:absolute; top:0; bottom:0; left:calc(var(--gutter) + (100% - var(--gutter)) * .965); width:2px; margin-left:-1px; background:linear-gradient(180deg, var(--sw-eng), color-mix(in srgb, var(--sw-wait) 92%, transparent)); box-shadow:0 0 14px color-mix(in srgb, var(--sw-eng) 85%, transparent); pointer-events:none; z-index:5; }
.swl-now::before { content:""; position:absolute; top:0; bottom:0; right:0; width:52px; background:linear-gradient(90deg, transparent, color-mix(in srgb, var(--sw-eng) 12%, transparent)); }
.swl-tip { position:absolute; z-index:20; pointer-events:none; width:250px; background:var(--sw-elev); border:1px solid var(--sw-line-strong); border-radius:10px; padding:10px 12px; box-shadow:0 14px 36px rgba(0,0,0,.45); font:400 11px/1.4 var(--sw-mono); }
.swl-tip-head { display:flex; justify-content:space-between; padding-bottom:6px; margin-bottom:6px; border-bottom:1px dashed var(--sw-line-strong); color:var(--sw-muted); }
.swl-tip-type { font-weight:700; padding:1px 6px; border-radius:4px; font-size:10px; text-transform:uppercase; color:var(--k); background:color-mix(in srgb, var(--k) 20%, transparent); }
.swl-tip-title { color:var(--sw-ink); font:600 12px/1.4 var(--sw-sans); margin-bottom:4px; }
.swl-tip-cmd { color:var(--sw-soft); background:var(--sw-deep); border:1px solid var(--sw-line); border-radius:5px; padding:5px 7px; margin-bottom:7px; word-break:break-all; font-size:10.5px; max-height:66px; overflow:hidden; }
.swl-barcode { height:12px; opacity:.45; border-radius:2px; margin-bottom:4px; background:repeating-linear-gradient(90deg, var(--sw-ink) 0 2px, transparent 2px 4px, var(--sw-ink) 4px 5px, transparent 5px 8px, var(--sw-ink) 8px 11px, transparent 11px 13px); }
.swl-tip-hint { text-align:center; color:var(--sw-subtle); font-size:9.5px; }
.swl-dock2 { height:76px; flex:none; border-top:1px solid var(--sw-line); background:linear-gradient(180deg, var(--sw-panel), var(--sw-stage)); display:flex; flex-direction:column; }
.swl-seis { flex:1; display:flex; align-items:center; gap:10px; padding:4px 12px 3px; min-height:0; }
.swl-seis-meta { width:146px; flex:none; display:flex; flex-direction:column; gap:2px; font-family:var(--sw-mono); }
.swl-seis-label { font-size:9.2px; letter-spacing:.09em; color:var(--sw-subtle); font-weight:700; }
.swl-seis-stats { font-size:11px; color:var(--sw-ink); font-weight:600; }
.swl-seis-stats span { color:var(--sw-success); } .swl-seis-stats b { color:var(--sw-wait); }
.swl-seis svg { flex:1; height:40px; width:100%; min-width:0; display:block; border-radius:6px; background:var(--sw-void); border:1px solid var(--sw-line); box-shadow:inset 0 1px 6px rgba(0,0,0,.3); }
.swl-ticker { height:24px; border-top:1px solid var(--sw-line); padding:0 12px; display:flex; align-items:center; gap:8px; font:400 10.5px/1 var(--sw-mono); color:var(--sw-muted); overflow:hidden; white-space:nowrap; }
.swl-ticker-tag { color:var(--sw-eng); font-weight:700; letter-spacing:.06em; font-size:9.5px; flex:none; }
.swl-ticker-text { overflow:hidden; text-overflow:ellipsis; color:var(--sw-soft); }
.swl-ticker-text b { color:var(--sw-ink); }
.swl-ticker-text code { color:var(--sw-code); }
.swl-sub { flex:1; overflow-y:auto; padding:14px; display:flex; flex-direction:column; gap:10px; }
.swl-wf { background:var(--sw-panel); border:1px solid var(--sw-line); border-radius:10px; padding:10px 12px; display:flex; flex-direction:column; gap:6px; }
.swl-wf-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:4px; font-weight:600; font-size:13px; color:var(--sw-ink); }
.swl-wf-head span { font:400 11px/1 var(--sw-mono); color:var(--sw-muted); }
.swl-wf-top { display:flex; align-items:center; gap:8px; font:400 11.5px/1.3 var(--sw-mono); min-width:0; }
.swl-wf-top .ty { padding:1px 6px; border-radius:4px; font-weight:700; font-size:10px; color:var(--k); background:color-mix(in srgb, var(--k) 20%, transparent); flex:none; }
.swl-wf-top b { color:var(--sw-ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
.swl-wf-top .at { margin-left:auto; color:var(--sw-muted); flex:none; }
.swl-wf-bar { height:8px; border-radius:99px; background:color-mix(in srgb, var(--sw-ink) 5%, transparent); position:relative; overflow:hidden; }
.swl-wf-bar i { position:absolute; top:0; bottom:0; border-radius:99px; background:var(--k); min-width:4px; }
.swl-rove { flex:1; min-height:0; display:flex; flex-direction:column; background:var(--sw-panel); }
`
