/** Rove's transcript, decision and composer, restyled through their `data-tp-part` marks as the cab's dispatch log. */
export const CSS_HOST = `
.sw-cab .sw-log { padding:0; overflow:hidden; display:flex; flex-direction:column; }
.sw-cab [data-tp-part="transcript"] { font:12.2px/1.62 var(--sw-mono); color:var(--sw-ink); }
.sw-cab [data-tp-part="transcript-thread"] { padding:6px 15px 13px; }
.sw-cab [data-tp-part="entry"] { margin-top:9px; border-left:0; padding-left:0; }
.sw-cab [data-tp-part="entry"][data-role="user"] { background:color-mix(in srgb,var(--sw-info) 9%,transparent); border-left:2.5px solid #61aaf2;
  border-radius:0 6px 6px 0; padding:6px 10px; margin:10px 0 11px; font:12.5px/1.55 var(--sw-sans); }
.sw-cab [data-tp-part="entry"][data-role="assistant"] { font:12.8px/1.58 var(--sw-sans); }
.sw-cab [data-tp-part="entry-head"] { font:600 10.5px var(--sw-mono); letter-spacing:.04em; }
.sw-cab [data-tp-part="entry-who"] { color:var(--sw-ink3); text-transform:uppercase; }
.sw-cab [data-tp-part="entry"][data-role="user"] [data-tp-part="entry-who"] { color:#61aaf2; }
.sw-cab [data-tp-part="entry-time"] { color:var(--sw-ink3); opacity:.75; }
.sw-cab [data-tp-part="thinking"] { color:var(--sw-ink3); font:italic 11.5px/1.5 var(--sw-mono); }
.sw-cab [data-tp-part="thinking"]::before { content:"▸ "; font-style:normal; }
.sw-cab [data-tp-part="tools-fold"] { margin:4px 0; color:var(--sw-ink3); font:11.5px var(--sw-mono); }
.sw-cab [data-tp-part="tool"] { margin:3px 0; font:12px var(--sw-mono); }
.sw-cab [data-tp-part="tool-name"] { color:var(--sw-wait); font-weight:700; }
.sw-cab [data-tp-part="tool-name"]::before { content:""; display:inline-block; width:7px; height:7px; border-radius:50%; background:var(--sw-run);
  margin-right:7px; vertical-align:1px; }
.sw-cab [data-tp-part="tool"][data-failed] [data-tp-part="tool-name"]::before { background:var(--sw-err); }
.sw-cab [data-tp-part="tool"][data-failed] [data-tp-part="tool-name"] { color:var(--sw-err-ink); }
.sw-cab [data-tp-part="tool-arg"] { color:var(--sw-info-ink); background:color-mix(in srgb,var(--sw-info) 10%,transparent); padding:0 5px; border-radius:3px; }
.sw-cab [data-tp-part="tool-time"] { color:var(--sw-ink3); font-size:11px; }
.sw-cab [data-tp-part="tool-output"], .sw-cab [data-tp-part="tool-full"], .sw-cab [data-tp-part="tool-edit"] {
  background:var(--sw-well); border:1px solid var(--sw-line-soft); border-radius:7px; color:var(--sw-ink2); font:11.3px/1.5 var(--sw-mono); }
.sw-cab [data-tp-part="tool"][data-failed] [data-tp-part="tool-output"] { border-color:color-mix(in srgb,var(--sw-err) 45%,transparent);
  background:color-mix(in srgb,var(--sw-err) 10%,transparent); color:var(--sw-err-ink); }
.sw-cab [data-tp-part="tool-edit"] [data-line="add"] { background:color-mix(in srgb,var(--sw-run) 11%,transparent); color:var(--sw-run-ink); }
.sw-cab [data-tp-part="tool-edit"] [data-line="del"] { background:color-mix(in srgb,var(--sw-err) 11%,transparent); color:var(--sw-err-ink); }
.sw-cab [data-tp-part="notice"] { background:var(--sw-well); border:1px dashed var(--sw-line-strong); border-radius:6px; color:var(--sw-ink3);
  font:11px var(--sw-mono); }
.sw-cab [data-tp-part="notice"][data-status="failed"] { border-color:color-mix(in srgb,var(--sw-err) 50%,transparent); color:var(--sw-err-ink); }

.sw-cab [data-tp-part="tool-line"] { border-radius:4px; padding:1px 4px; margin:0 -4px; }
.sw-cab [data-tp-part="tool-line"]:hover { background:var(--sw-inset); }
.sw-cab [data-tp-part="tools-summary"] { color:var(--sw-ink3); font:11.5px var(--sw-mono); border-radius:4px; padding:1px 4px; margin:0 -4px; }
.sw-cab [data-tp-part="tools-summary"]:hover { color:var(--sw-ink); background:var(--sw-inset); }
.sw-cab [data-tp-part="entry-head"] { opacity:.8; }
.sw-cab [data-tp-part="entry-copy"] { color:var(--sw-ink3); }
.sw-cab .sw-streaming { flex:none; margin:0; padding:5px 15px 7px; font:12px var(--sw-mono); background:var(--sw-term); }

.sw-composer [data-tp-part="composer"] { flex:1; min-width:0; min-height:0; padding:0; }
.sw-composer [data-tp-part="composer-row"] { background:var(--sw-well); border:1px solid var(--sw-line); border-radius:7px; padding:0 0 0 4px; box-shadow:none; }
.sw-composer [data-tp-part="composer-row"]:focus-within { border-color:#cc785c; }
.sw-composer [data-tp-part="composer-field"] { min-height:30px; }
.sw-composer [data-tp-part="composer-attach"] { color:var(--sw-ink3); width:26px; height:26px; margin:2px 0; border-radius:5px; }
.sw-composer [data-tp-part="composer-attach"]:hover { color:var(--sw-ink); background:var(--sw-inset); }
.sw-composer [data-tp-part="composer-input"] { font:12.2px/1.5 var(--sw-mono); color:var(--sw-ink); }
.sw-composer [data-tp-part="composer-send"] { margin:2px; height:26px; border-radius:6px; border:1px solid var(--sw-line-strong); background:var(--sw-elev);
  color:var(--sw-ink); font:700 11px var(--sw-mono); }
.sw-composer [data-tp-part="composer-send"]:hover { background:#cc785c; color:#111; border-color:#cc785c; }

.sw-held [data-tp-part="decision"] { gap:6px; }
.sw-held [data-tp-part="decision-option"] { border:1px solid var(--sw-line); background:var(--sw-card); color:var(--sw-ink2); font:600 11px var(--sw-mono);
  border-radius:6px; padding:4px 10px; }
.sw-held [data-tp-part="decision-option"]:hover { border-color:var(--sw-line-strong); color:var(--sw-ink); }
.sw-held [data-tp-part="decision-option"][data-recommended] { border-color:#cc785c; color:var(--sw-ink); background:rgba(204,120,92,.18); }
.sw-held [data-tp-part="decision"][data-answered] { opacity:.6; }
`
