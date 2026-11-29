/** Rove's own controls (transcript, composer, search, decision) in the mockup's cards look, through their `data-tp-part` marks. */
const T = ".swl-centre [data-tp-part"
export const CSS_HOST = `
${T}="transcript"] { flex:1; min-height:0; background:radial-gradient(400px 200px at 50% 0%, color-mix(in srgb, var(--sw-eng) 4.5%, transparent), transparent 70%), var(--sw-body); color:var(--sw-ink); font:400 12px/1.62 var(--sw-mono); }
${T}="transcript-thread"] { padding:12px 14px; }
${T}="entry"] { margin:0 0 10px; padding:4px 6px; border-radius:6px; }
${T}="entry"] { position:relative; }
/* The mockup's cards have no who/time line: only Copy stays, floating in the corner while the pointer is on the entry. */
${T}="entry-head"] { position:absolute; top:2px; right:4px; z-index:1; margin:0; opacity:0; transition:opacity .15s ease; font:400 9.5px/1.3 var(--sw-mono); color:var(--sw-subtle); }
${T}="entry"]:hover > [data-tp-part="entry-head"], ${T}="entry-head"]:focus-within { opacity:1; }
${T}="entry-who"], ${T}="entry-time"] { display:none; }
${T}="entry-copy"] { padding:1px 5px; border-radius:4px; background:var(--sw-elev); border:1px solid var(--sw-line); color:var(--sw-muted); font:400 9.5px/1.3 var(--sw-mono); }
${T}="entry-who"] { color:var(--sw-muted); font-weight:600; }
${T}="entry"][data-role="user"] { background:color-mix(in srgb, var(--sw-ink) 3.5%, transparent); border:1px solid var(--sw-line); border-left:2px solid var(--sw-gemini); padding:7px 10px; border-radius:7px; font:400 12.5px/1.6 var(--sw-sans); }
${T}="thinking"] { margin:4px 0; padding:4px 8px; border-radius:6px; background:color-mix(in srgb, var(--sw-think) 6.5%, transparent); border:1px dashed color-mix(in srgb, var(--sw-think) 24%, transparent); color:var(--sw-muted); font:400 11px/1.5 var(--sw-mono); font-style:normal; }
${T}="thinking"]::before { content:"✦ "; color:var(--sw-think); }
${T}="tools-fold"] { margin:6px 0; }
${T}="tools-summary"] { display:flex; align-items:center; gap:6px; width:max-content; padding:1px 7px; border-radius:5px; border:1px solid var(--sw-line); background:color-mix(in srgb, var(--sw-ink) 3%, transparent); color:var(--sw-muted); font:600 10px/1.5 var(--sw-mono); letter-spacing:.04em; cursor:pointer; }
${T}="tools-summary"] > span:last-child:not(:first-child) { color:var(--sw-err-ink); }
${T}="tool-line"] { display:flex; align-items:baseline; gap:7px; min-width:0; cursor:pointer; list-style:none; }
${T}="tool-line"]::-webkit-details-marker { display:none; }
${T}="tool"] { --k:var(--sw-other); margin:6px 0 6px 2px; font-size:11.5px; }
${T}="tool"][data-tool="read"], ${T}="tool"][data-tool="grep"], ${T}="tool"][data-tool="glob"], ${T}="tool"][data-tool="search"] { --k:var(--sw-read); }
${T}="tool"][data-tool="edit"], ${T}="tool"][data-tool="write"], ${T}="tool"][data-tool="patch"] { --k:var(--sw-write); }
${T}="tool"][data-tool="bash"], ${T}="tool"][data-tool="shell"] { --k:var(--sw-bash); }
${T}="tool"][data-failed]:not([data-failed="false"]) { --k:var(--sw-error); }
${T}="tool-name"] { display:inline-flex; align-items:center; gap:7px; align-self:center; color:var(--k); font-weight:700; flex:none; }
${T}="tool-name"]::before { content:""; width:7px; height:7px; border-radius:50%; background:var(--k); }
${T}="tool-arg"] { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--sw-soft); background:color-mix(in srgb, var(--k) 10%, transparent); border:1px solid color-mix(in srgb, var(--k) 18%, transparent); padding:0 5px; border-radius:4px; font-size:11px; }
${T}="tool-time"] { margin-left:auto; padding-left:6px; color:var(--sw-subtle); font-size:10.5px; white-space:nowrap; }
${T}="tool-output"], ${T}="tool-full"] { margin:6px 0 0; padding:6px 9px; max-height:132px; overflow:auto; border-radius:7px; border:1px solid var(--sw-line); background:var(--sw-deep); color:var(--sw-soft); font:400 11px/1.5 var(--sw-mono); white-space:pre-wrap; overflow-wrap:anywhere; }
${T}="tool"][data-failed]:not([data-failed="false"]) [data-tp-part="tool-output"] { border-color:color-mix(in srgb, var(--sw-error) 42%, transparent); background:color-mix(in srgb, var(--sw-error) 9%, transparent); color:var(--sw-err-ink); }
${T}="tool-edit"] { margin:6px 0 0; padding:4px 0; max-height:200px; overflow:auto; border-radius:7px; border:1px solid var(--sw-line); background:var(--sw-deep); font:400 11px/1.55 var(--sw-mono); }
${T}="tool-edit"] [data-line] { display:block; padding:0 9px; white-space:pre-wrap; overflow-wrap:anywhere; }
${T}="tool-edit"] [data-line="add"] { background:color-mix(in srgb, var(--sw-success) 11%, transparent); color:var(--sw-add-ink); }
${T}="tool-edit"] [data-line="del"] { background:color-mix(in srgb, var(--sw-error) 11%, transparent); color:var(--sw-rem-ink); }
${T}="notice"] { margin:6px 0; padding:2px 6px; border:0; background:transparent; color:var(--sw-subtle); font:400 10.5px/1.4 var(--sw-mono); }
${T}="entry"] code { background:color-mix(in srgb, var(--sw-read) 12%, transparent); color:var(--sw-code); padding:1px 5px; border-radius:4px; font-size:11px; }
${T}="composer"] { flex:none; margin:0 10px 8px; padding:0; border:0; background:transparent; box-shadow:none; }
${T}="composer-row"] { display:flex; align-items:center; gap:8px; min-height:0; padding:2px 6px 2px 10px; border-radius:8px; background:var(--sw-elev); border:1px solid var(--sw-line); }
${T}="composer-row"]:focus-within { border-color:color-mix(in srgb, var(--sw-eng) 58%, transparent); }
${T}="composer-attach"] { width:24px; height:24px; min-width:0; min-height:0; flex:none; display:grid; place-items:center; color:var(--sw-muted); }
${T}="composer-attach"] svg { width:13px; height:13px; }
${T}="composer-field"]::before { content:">"; margin-right:8px; font:700 12px/1 var(--sw-mono); color:var(--sw-eng); }
${T}="composer-field"] { display:flex; align-items:center; flex:1; min-width:0; min-height:0; height:auto; padding:0; }
${T}="composer-input"] { flex:1; min-width:0; min-height:0; padding:4px 0; border:0; outline:0; background:transparent; color:var(--sw-ink); font:400 12px/1.5 var(--sw-mono); box-shadow:none; }
${T}="composer-input"]::placeholder { color:var(--sw-subtle); }
${T}="composer-send"] { flex:none; height:auto; padding:3px 8px; border:0; border-radius:5px; background:color-mix(in srgb, var(--sw-eng) 24%, var(--sw-inset)); color:var(--sw-ink); font:600 10.5px/1.3 var(--sw-mono); box-shadow:none; }
${T}="composer-send"]:hover { background:var(--sw-eng); color:var(--sw-on-color); }
.swl-search [data-tp-part="search"] { flex:1; min-width:0; height:100%; padding:0; border:0; outline:0; background:transparent; color:var(--sw-ink); font:400 12px/1 var(--sw-sans); box-shadow:none; }
.swl-search [data-tp-part="search"]::placeholder { color:var(--sw-subtle); }
.swl-dock [data-tp-part="decision"] { display:flex; flex-wrap:wrap; gap:6px; }
.swl-dock [data-tp-part="decision-option"] { padding:4px 9px; border-radius:6px; border:1px solid color-mix(in srgb, var(--sw-wait) 42%, transparent); background:color-mix(in srgb, var(--sw-body) 85%, transparent); color:var(--sw-wait-ink); font:400 11px/1.3 var(--sw-mono); box-shadow:none; }
.swl-dock [data-tp-part="decision-option"][data-recommended]:not([data-recommended="false"]) { border-color:var(--sw-wait); font-weight:700; }
.swl-dock [data-tp-part="decision-option"]:hover { background:var(--sw-wait); color:#151412; }
.swl-dock [data-tp-part="decision-input"] { flex:1; min-width:120px; padding:4px 9px; border-radius:6px; border:1px solid color-mix(in srgb, var(--sw-wait) 42%, transparent); background:color-mix(in srgb, var(--sw-body) 85%, transparent); color:var(--sw-ink); font:400 11px/1.3 var(--sw-mono); }
`
