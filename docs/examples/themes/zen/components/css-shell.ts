/** Inks, the top bar, the rail (header, groups, rows, footer) and the breathing dot. */
export const CSS_SHELL = `
:root[data-tp-pack$="zen"] {
  --z-bg: var(--paper);
  --z-sheet: var(--surface);
  --z-ink: var(--ink);
  --z-ink2: var(--muted);
  --z-ink3: color-mix(in srgb, var(--ink) 47%, var(--paper));
  --z-ink4: color-mix(in srgb, var(--ink) 27%, var(--paper));
  --z-hair: color-mix(in srgb, var(--ink) 12.5%, transparent);
  --z-hair-soft: color-mix(in srgb, var(--ink) 6.8%, transparent);
  --z-hair-strong: color-mix(in srgb, var(--ink) 30%, transparent);
  --z-ok: var(--success);
  --z-err: var(--error);
  --z-wait: var(--warning);
  --z-add-bg: color-mix(in srgb, var(--success) 8%, transparent);
  --z-rem-bg: color-mix(in srgb, var(--error) 8%, transparent);
  --z-sans: "PingFang SC", "Hiragino Sans", -apple-system, BlinkMacSystemFont, "Helvetica Neue", system-ui, sans-serif;
  --z-serif: "Songti SC", "Hiragino Mincho ProN", "Iowan Old Style", "New York", Georgia, serif;
  --z-mono: "SF Mono", "JetBrains Mono", "IBM Plex Mono", Menlo, Consolas, ui-monospace, monospace;
  --z-ease: cubic-bezier(0.22, 1, 0.36, 1);
  --sidebar: var(--paper);
}
[data-tp-pack$="zen"] .zen-root, [data-tp-pack$="zen"] .zen-root * { box-sizing: border-box; }
/* The page frame: the centre column runs edge to edge between hairlines, like the mockup's sheet. */
[data-tp-pack$="zen"] .workspace { padding: 0; gap: 0; background: var(--surface); }
/* The package's own buttons only: Rove's controls inside a zen slot keep theirs. */
:where(.zen-root button:not([data-tp-part] button):not([data-tp-part]), button.zen-root) { all: unset; box-sizing: border-box; cursor: pointer; }
.zen-root button:focus-visible { outline: 1px solid var(--z-hair-strong); outline-offset: 2px; }
.zen-tab { font-variant-numeric: tabular-nums; }

/* ---------- focus mode: the side columns fade until you reach for them ---------- */
[data-tp-pack$="zen"] [data-tp-region="rail"], [data-tp-pack$="zen"] [data-tp-region="panel"] { transition: opacity .45s var(--z-ease); }
[data-tp-pack$="zen"][data-zen-focus="on"] [data-tp-region="rail"], [data-tp-pack$="zen"][data-zen-focus="on"] [data-tp-region="panel"] { opacity: .22; }
[data-tp-pack$="zen"][data-zen-focus="on"] [data-tp-region="rail"]:hover, [data-tp-pack$="zen"][data-zen-focus="on"] [data-tp-region="panel"]:hover { opacity: 1; }

/* ---------- top bar ---------- */
.zen-top { height: 46px; flex: none; display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 0 28px; border-bottom: 1px solid var(--z-hair); background: var(--z-bg); color: var(--z-ink); font: 13px/1.5 var(--z-sans); position: relative; z-index: 20; }
.zen-brand { display: flex; align-items: baseline; gap: 10px; flex: none; user-select: none; }
.zen-brand-word { font-size: 14px; font-weight: 500; letter-spacing: .26em; text-transform: lowercase; }
.zen-brand-slash { color: var(--z-ink4); font-weight: 200; font-size: 13px; }
.zen-brand-zen { font-family: var(--z-serif); font-size: 14.5px; color: var(--z-ink2); letter-spacing: .14em; }
.zen-filters { display: flex; align-items: center; gap: 22px; height: 100%; position: relative; min-width: 0; }
.zen-root .zen-filter { position: relative; height: 100%; display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 300; color: var(--z-ink3); letter-spacing: .04em; white-space: nowrap; transition: color .25s var(--z-ease); }
.zen-root .zen-filter:hover { color: var(--z-ink); }
.zen-root .zen-filter[aria-pressed="true"] { color: var(--z-ink); font-weight: 600; }
.zen-filter .zen-cnt { font: 400 10.5px var(--z-mono); color: var(--z-ink4); }
.zen-filter[aria-pressed="true"] .zen-cnt { color: var(--z-ink2); }
.zen-fdot { width: 4.5px; height: 4.5px; border-radius: 50%; display: inline-block; margin-right: 1px; }
.zen-underline { position: absolute; left: 0; bottom: -1px; height: 1px; background: var(--z-ink); pointer-events: none; transition: transform .36s var(--z-ease), width .36s var(--z-ease); }
.zen-top-right { display: flex; align-items: center; gap: 18px; flex: none; min-width: 0; }
.zen-root .zen-whisper { display: inline-flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--z-ink3); max-width: 300px; min-width: 0; transition: color .25s; }
.zen-root .zen-whisper:hover { color: var(--z-ink); }
.zen-whisper-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 300; animation: zen-in .35s var(--z-ease) both; }
.zen-vsep { width: 1px; height: 12px; background: var(--z-hair); flex: none; }
.zen-root .zen-toggle { font-size: 12px; font-weight: 300; color: var(--z-ink3); letter-spacing: .08em; padding: 2px 0; position: relative; transition: color .25s; }
.zen-root .zen-toggle:hover { color: var(--z-ink); }
.zen-root .zen-toggle[aria-pressed="true"] { color: var(--z-ink); font-weight: 600; }
.zen-toggle[aria-pressed="true"]::after { content: ""; position: absolute; left: 0; right: 0; bottom: -2px; height: 1px; background: var(--z-ink); }
@media (max-width: 1180px) { .zen-whisper, .zen-vsep { display: none !important; } .zen-filters { gap: 14px; } }

/* ---------- rail header ---------- */
.zen-rail-top { padding: 12px 24px 6px 28px; font: 13px/1.5 var(--z-sans); color: var(--z-ink); }
.zen-rail-line { display: flex; align-items: center; gap: 12px; }
.zen-search { flex: 1; position: relative; display: flex; align-items: center; }
[data-tp-pack$="zen"] .zen-search [data-tp-part="search"] { width: 100%; height: auto; border: 0; border-bottom: 1px solid var(--z-hair); border-radius: 0; background: transparent; box-shadow: none; outline: none; padding: 3px 14px 5px 0; font: 300 12px/1.5 var(--z-sans); color: var(--z-ink); transition: border-color .25s; }
[data-tp-pack$="zen"] .zen-search [data-tp-part="search"]::placeholder { color: var(--z-ink4); font-weight: 300; }
[data-tp-pack$="zen"] .zen-search [data-tp-part="search"]:focus { border-bottom-color: var(--z-ink); }
.zen-kbd { position: absolute; right: 0; font: 10px var(--z-mono); color: var(--z-ink4); pointer-events: none; }
.zen-root .zen-new { font-size: 11.5px; color: var(--z-ink3); letter-spacing: .06em; padding: 3px 0 5px; white-space: nowrap; transition: color .2s; }
.zen-root .zen-new:hover { color: var(--z-ink); }
.zen-pages { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 8px; font: 10.5px var(--z-mono); }
.zen-root .zen-page { color: var(--z-ink4); transition: color .2s; }
.zen-root .zen-page:hover, .zen-root .zen-page[aria-current="page"] { color: var(--z-ink); }

/* ---------- group header ---------- */
.zen-root.zen-ws { display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px 24px 4px 28px; color: var(--z-ink3); transition: color .2s; }
.zen-root.zen-ws:hover { color: var(--z-ink); }
.zen-root .zen-ws-name { font: 500 10px var(--z-mono); letter-spacing: .16em; text-transform: uppercase; flex: none; max-width: 70%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zen-ws-line { flex: 1; height: 1px; background: var(--z-hair-soft); }
.zen-ws-count { font: 10px var(--z-mono); color: var(--z-ink4); flex: none; }
.zen-root .zen-ws-new { font: 12px var(--z-mono); color: var(--z-ink4); opacity: 0; transition: opacity .2s; }
.zen-ws:hover .zen-ws-new, .zen-root .zen-ws-new:focus-visible { opacity: 1; }

/* ---------- session row: type, weight, a breathing dot, a hairline ---------- */
.zen-root.zen-row { position: relative; display: flex; flex-direction: column; width: 100%; padding: 6.5px 24px 6.5px 28px; font: 13px/1.5 var(--z-sans); text-align: left; }
.zen-row[aria-current="true"] { padding-top: 8px; padding-bottom: 8px; }
.zen-row-main { display: flex; align-items: center; gap: 11px; min-width: 0; }
.zen-title { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12.8px; letter-spacing: .01em; transition: transform .26s var(--z-ease), color .25s; }
.zen-row:hover .zen-title { color: var(--z-ink); transform: translateX(3px); }
.zen-row[data-status="waiting"] .zen-title { font-weight: 600; color: var(--z-ink); }
.zen-row[data-status="running"] .zen-title, .zen-row[data-status="done"] .zen-title { font-weight: 400; color: var(--z-ink); }
.zen-row[data-status="error"] .zen-title { font-weight: 600; color: var(--z-err); }
.zen-row[data-status="idle"] .zen-title, .zen-row[data-status="busy"] .zen-title { font-weight: 300; color: var(--z-ink2); }
.zen-row[data-status="merged"] .zen-title { font-weight: 300; color: var(--z-ink3); }
.zen-row[aria-current="true"] .zen-title { color: var(--z-ink); font-weight: 600; }
.zen-row[aria-current="true"][data-status="error"] .zen-title { color: var(--z-err); }
.zen-stag { flex: none; max-width: 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 10.5px var(--z-mono); letter-spacing: .02em; color: var(--z-ink4); font-variant-numeric: tabular-nums; }
.zen-row[data-status="waiting"] .zen-stag { font: 500 11px var(--z-sans); color: var(--z-wait); }
.zen-row[data-status="running"] .zen-stag { color: var(--z-ok); }
.zen-row[data-status="done"] .zen-stag { color: var(--info); }
.zen-row[data-status="error"] .zen-stag { color: var(--z-err); font-weight: 600; }
.zen-sline { height: 1px; margin: 5px -24px 0 23px; position: relative; }
.zen-sline[data-on="true"] { background: var(--zc); transform-origin: left center; animation: zen-draw .42s var(--z-ease) both; }
.zen-sline[data-on="true"]::after { content: ""; position: absolute; right: 0; top: -2px; width: 5px; height: 5px; border-radius: 50%; background: var(--zc); }
.zen-ssub { margin: 5px 0 0 23px; font: 10.5px var(--z-mono); color: var(--z-ink3); display: flex; align-items: center; gap: 7px; min-width: 0; white-space: nowrap; animation: zen-in .35s var(--z-ease) both; }
.zen-ssub .zen-br { overflow: hidden; text-overflow: ellipsis; max-width: 160px; }
.zen-add { color: var(--z-ok); }
.zen-rem { color: var(--z-err); }
@keyframes zen-draw { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes zen-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }

/* ---------- the breathing dot ---------- */
.zen-dot { width: 12px; height: 12px; flex: none; position: relative; display: grid; place-items: center; }
.zen-core { width: 6px; height: 6px; border-radius: 50%; background: var(--zc); position: relative; z-index: 2; }
.zen-halo { position: absolute; inset: 0; border-radius: 50%; border: 1px solid var(--zc); opacity: 0; pointer-events: none; }
.zen-dot[data-status="running"] .zen-core { width: 6.5px; height: 6.5px; animation: zen-breathe 2.8s ease-in-out infinite; }
.zen-dot[data-status="running"] .zen-halo { animation: zen-ripple 2.8s ease-out infinite; }
.zen-dot[data-status="waiting"] .zen-core { width: 5.2px; height: 5.2px; }
.zen-dot[data-status="waiting"] .zen-halo { opacity: .85; inset: -1px; animation: zen-wait 2.2s ease-in-out infinite; }
.zen-dot[data-status="error"] .zen-core { width: 5.8px; height: 5.8px; background: var(--z-err); border-radius: 1px; transform: rotate(45deg); animation: zen-errp 1.6s ease-in-out infinite; }
.zen-dot[data-status="error"] .zen-halo { border-color: var(--z-err); border-radius: 1px; transform: rotate(45deg); animation: zen-ripple 1.6s ease-out infinite; }
.zen-dot[data-status="done"] .zen-core { width: 5.4px; height: 5.4px; }
.zen-dot[data-status="done"] .zen-halo { opacity: .5; inset: 1px; }
.zen-dot[data-status="idle"] .zen-core, .zen-dot[data-status="busy"] .zen-core { width: 5px; height: 5px; background: transparent; border: 1px solid var(--zc); opacity: .72; }
.zen-dot[data-status="merged"] .zen-core { width: 4.4px; height: 4.4px; border-radius: .5px; transform: rotate(45deg); background: var(--z-ink4); opacity: .75; }
@media (prefers-reduced-motion: no-preference) { .zen-burst-wrap .zen-halo { animation: zen-burst .9s var(--z-ease) !important; } }
@keyframes zen-breathe { 0%, 100% { transform: scale(.82); opacity: .68; } 50% { transform: scale(1.2); opacity: 1; } }
@keyframes zen-ripple { 0% { transform: scale(.65); opacity: .55; } 100% { transform: scale(2.15); opacity: 0; } }
@keyframes zen-wait { 0%, 100% { transform: scale(.92); opacity: .88; } 50% { transform: scale(1.24); opacity: .3; } }
@keyframes zen-errp { 0%, 100% { transform: rotate(45deg) scale(.9); opacity: .8; } 50% { transform: rotate(45deg) scale(1.22); opacity: 1; } }
@keyframes zen-burst { 0% { transform: scale(.7); opacity: .95; } 100% { transform: scale(2.8); opacity: 0; } }

/* ---------- the 36px foot shared by all three columns ---------- */
.zen-foot { flex: none; height: 36px; border-top: 1px solid var(--z-hair); display: flex; align-items: center; justify-content: space-between; gap: 12px; font: 10.5px var(--z-mono); color: var(--z-ink3); }
.zen-root.zen-rail-foot { padding: 0 24px 0 28px; width: 100%; }
.zen-tally { display: flex; align-items: center; gap: 14px; min-width: 0; overflow: hidden; }
.zen-tally span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.zen-tally i { width: 5px; height: 5px; border-radius: 50%; display: inline-block; }
.zen-tally b { font-weight: 600; color: var(--z-ink2); }
.zen-root .zen-foot-link { color: var(--z-ink4); transition: color .2s; white-space: nowrap; }
.zen-root .zen-foot-link:hover { color: var(--z-ink); }

@media (prefers-reduced-motion: reduce) {
  .zen-root *, .zen-root *::before, .zen-root *::after { animation: none !important; transition: none !important; }
}
`
