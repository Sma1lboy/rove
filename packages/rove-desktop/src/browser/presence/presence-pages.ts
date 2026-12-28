export const CURSOR_SIZE = 96
export const CURSOR_TIP = 24
export const HUD_PAD = 16
export const HUD_HEIGHT = 34

const BASE = `
:root {
  color-scheme: dark light;
  --paper: #141413; --popover: #121211; --inset: #2b2a27; --menu: #33312e; --line: #3a3835;
  --ink: #eae7df; --muted: #a9a39a; --accent: #cc785c; --error: #ec6f74; --warning: #e8c96b;
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  --mono: "JetBrains Mono", "SF Mono", Menlo, Consolas, ui-monospace, monospace;
  --snap: cubic-bezier(0.2, 0.8, 0.2, 1);
}
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; user-select: none; -webkit-user-select: none; cursor: default; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; }
}
`

const LOOK = `
function look(vars) {
  const style = document.documentElement.style
  for (const name in vars) style.setProperty(name, vars[name])
}
`

const page = (style: string, body: string, script: string) =>
  `data:text/html;charset=utf-8,${encodeURIComponent(
    `<!doctype html><html><head><meta charset="utf-8"><style>${BASE}${style}</style></head><body>${body}<script>${LOOK}${script}</script></body></html>`,
  )}`

const CURSOR_STYLE = `
#at { position: absolute; left: ${CURSOR_TIP}px; top: ${CURSOR_TIP}px; transition: translate 120ms var(--snap); }
#cursor { position: absolute; left: 0; top: 0; opacity: 0; scale: 0.5; transform-origin: 0 0; transition: opacity 140ms ease-out, scale 220ms var(--snap); }
#cursor[data-on] { opacity: 1; scale: 1; }
#cursor:not([data-on]) { transition: opacity 120ms ease-in, scale 160ms ease-in; }
#arrow { position: absolute; left: -3px; top: -3px; display: block; overflow: visible; transform-origin: 3px 3px; transition: scale 110ms var(--snap); filter: drop-shadow(0 1px 1.5px rgb(0 0 0 / 40%)) drop-shadow(0 3px 6px rgb(0 0 0 / 22%)); }
#arrow path { fill: var(--accent); stroke: #fff; stroke-width: 2.4; paint-order: stroke fill; stroke-linejoin: round; transition: fill 140ms ease-out; }
#cursor[data-press] #arrow { scale: 0.82; }
#cursor[data-fail] #arrow path { fill: var(--error); }
#cursor[data-fail] { animation: shake 320ms ease-in-out; }
@keyframes shake { 20% { translate: -3px 0; } 45% { translate: 3px 0; } 70% { translate: -2px 0; } 90% { translate: 1px 0; } }
.ring { position: absolute; left: -8px; top: -8px; width: 16px; height: 16px; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--accent); box-shadow: 0 0 0 1px rgb(255 255 255 / 75%), inset 0 0 0 1px rgb(255 255 255 / 45%); opacity: 0; }
.ring[data-go] { animation: ring 320ms cubic-bezier(0.2, 0.7, 0.3, 1) both; }
#cursor[data-fail] .ring { border-color: var(--error); }
@keyframes ring { from { opacity: 1; scale: 0.4; } 60% { opacity: 0.7; } to { opacity: 0; scale: 2.6; } }
@media (prefers-reduced-motion: reduce) {
  .ring[data-go] { animation: flash 320ms linear both !important; animation-duration: 320ms !important; scale: 2.2; }
  @keyframes flash { from { opacity: 0.9; } to { opacity: 0; } }
}
#badge { position: absolute; left: 23px; top: 3px; box-sizing: border-box; height: 18px; min-width: 18px; padding: 0 5px; border-radius: 9px; display: flex; align-items: center; justify-content: center; gap: 2px; background: var(--accent); color: var(--paper); font: 600 10px/1 var(--mono); white-space: nowrap; box-shadow: 0 0 0 1.3px #fff, 0 2px 6px rgb(0 0 0 / 30%); scale: 0; opacity: 0; transform-origin: 0 0; transition: scale 180ms var(--snap), opacity 120ms ease-out; }
#badge[data-on] { scale: 1; opacity: 1; }
#badge svg { display: block; width: 11px; height: 11px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
#badge i { width: 2.5px; height: 2.5px; border-radius: 50%; background: currentColor; animation: dot 900ms ease-in-out infinite; }
#badge i:nth-child(2) { animation-delay: 150ms; }
#badge i:nth-child(3) { animation-delay: 300ms; }
@keyframes dot { 0%, 60%, 100% { translate: 0 0; opacity: 0.55; } 30% { translate: 0 -2.5px; opacity: 1; } }
#badge[data-kind="scroll"] svg { animation: bob 700ms ease-in-out infinite; }
#badge[data-kind="upload"] svg { animation: lift 800ms ease-in-out infinite; }
@keyframes bob { 0%, 100% { translate: 0 -1.5px; } 50% { translate: 0 1.5px; } }
@keyframes lift { 0%, 100% { translate: 0 1.5px; } 50% { translate: 0 -1.5px; } }
`

const CURSOR_BODY = `<div id="at"><div id="cursor"><span class="ring"></span><svg id="arrow" width="26" height="26" viewBox="0 0 26 26"><path d="M3.6 3.6 21.4 10.1 13.4 13.4 10.1 21.4z"/></svg><span id="badge"></span></div></div>`

const CURSOR_SCRIPT = `
const cursor = document.getElementById("cursor"), badgeEl = document.getElementById("badge"), at = document.getElementById("at")
const ring = document.querySelector(".ring")
const GLYPH = {
  type: "<i></i><i></i><i></i>",
  upload: '<svg viewBox="0 0 12 12"><path d="M6 10V2.5M2.8 5.5 6 2.3l3.2 3.2"/></svg>',
  scroll: '<svg viewBox="0 0 12 12"><path d="M6 2v8M2.8 6.8 6 10l3.2-3.2"/></svg>',
  check: '<svg viewBox="0 0 12 12"><path d="M2.5 6.4 5 8.8l4.5-5.3"/></svg>',
  select: '<svg viewBox="0 0 12 12"><path d="M3.5 4.6 6 2.2l2.5 2.4M3.5 7.4 6 9.8l2.5-2.4"/></svg>',
}
let failTimer = 0, pressTimer = 0
function show() { cursor.setAttribute("data-on", "") }
function hide() { cursor.removeAttribute("data-on"); badge(null) }
function shift(x, y) { at.style.translate = x + "px " + y + "px" }
function ripple() { ring.removeAttribute("data-go"); void ring.offsetWidth; ring.setAttribute("data-go", "") }
function press() {
  cursor.removeAttribute("data-fail")
  cursor.setAttribute("data-press", "")
  clearTimeout(pressTimer)
  pressTimer = setTimeout(() => cursor.removeAttribute("data-press"), 130)
  ripple()
}
function badge(kind, text) {
  if (!kind || !(kind in GLYPH || text)) return badgeEl.removeAttribute("data-on")
  badgeEl.setAttribute("data-kind", kind)
  if (text) badgeEl.textContent = text
  else badgeEl.innerHTML = GLYPH[kind]
  badgeEl.setAttribute("data-on", "")
}
function calm() {
  ring.removeAttribute("data-go")
  badge(null)
}
function fail() {
  badge(null)
  cursor.removeAttribute("data-fail"); void cursor.offsetWidth
  cursor.setAttribute("data-fail", "")
  ripple()
  clearTimeout(failTimer)
  failTimer = setTimeout(() => cursor.removeAttribute("data-fail"), 2400)
}
`

const HUD_STYLE = `
body { box-sizing: border-box; display: flex; align-items: flex-end; justify-content: center; padding: ${HUD_PAD}px 0; }
body[data-side="top"] { align-items: flex-start; }
#slot { flex: none; display: flex; align-items: center; min-height: ${HUD_HEIGHT}px; }
#pill { position: relative; flex: none; box-sizing: border-box; display: flex; align-items: center; gap: 8px; height: ${HUD_HEIGHT}px; padding: 0 5px 0 12px; border-radius: ${HUD_HEIGHT / 2}px; background: var(--popover); color: var(--ink); border: 0.5px solid var(--line); box-shadow: 0 1px 2px rgb(0 0 0 / 20%), 0 4px 12px rgb(0 0 0 / 18%); font: 500 12px/1 var(--sans); white-space: nowrap; overflow: hidden; opacity: 0; translate: 0 8px; transition: opacity 90ms ease-out, translate 200ms var(--snap), width 160ms var(--snap) var(--wait, 0ms), height 160ms var(--snap), background-color 160ms ease-out, border-color 160ms ease-out; }
body[data-side="top"] #pill:not([data-on]) { translate: 0 -8px; }
#pill[data-on] { opacity: 1; translate: 0 0; }
#pill:not([data-on]) { transition: opacity 100ms ease-in, translate 120ms ease-in; }
#pill[data-cut] { transition: none; }
#pill:not([data-act]) { padding-right: 14px; }
#pill[data-small] { height: 26px; gap: 6px; padding: 0 11px 0 9px; color: var(--muted); font-size: 11px; }
#pill[data-small]:hover { color: var(--ink); background: var(--inset); }
#pill[data-phase="ask"] { background: color-mix(in srgb, var(--warning) 16%, var(--popover)); border-color: color-mix(in srgb, var(--warning) 50%, var(--line)); }
#pill[data-phase="error"] { border-color: color-mix(in srgb, var(--error) 45%, var(--line)); }
#mark { position: relative; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); transition: background-color 160ms ease-out; }
#pill[data-small] #mark { width: 6px; height: 6px; }
#pill[data-phase="ask"] #mark { background: var(--warning); }
#pill[data-phase="error"] #mark { background: var(--error); }
#mark::after { content: ""; position: absolute; inset: 0; border-radius: 50%; background: inherit; opacity: 0; }
#pill[data-busy] #mark::after { animation: sonar 1400ms ease-out infinite; }
@keyframes sonar { from { opacity: 0.55; scale: 1; } to { opacity: 0; scale: 2.8; } }
#text { flex: 1 1 auto; display: grid; min-width: 0; line-height: 16px; }
#text span { grid-area: 1 / 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
#was { opacity: 0; pointer-events: none; }
#pill[data-moving] #text span { text-overflow: clip; }
#pill[data-moving] #text b { display: block; white-space: nowrap; }
#text b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; white-space: normal; margin-top: 1px; font-weight: 400; font-size: 11.5px; line-height: 15px; color: var(--muted); }
#pill[data-full] #text b { display: block; max-height: var(--tall, 240px); overflow-y: auto; }
#all { display: inline; height: auto; font-weight: 500; font-size: 11.5px; line-height: 17px; color: var(--muted); text-decoration: underline; text-underline-offset: 2px; }
#all:hover { color: var(--ink); }
#pill[data-moving] #all { display: none; }
#pill[data-note] { height: auto; min-height: ${HUD_HEIGHT}px; padding-top: 6px; padding-bottom: 6px; border-radius: ${HUD_HEIGHT / 2}px; }
#pill[data-phase="ask"] #text { font-weight: 600; color: color-mix(in srgb, var(--warning) 70%, var(--ink)); }
#pill[data-phase="ask"] #text b { color: var(--ink); }
a { flex: none; box-sizing: border-box; display: none; align-items: center; height: 24px; border-radius: 12px; color: var(--ink); text-decoration: none; cursor: default; transition: background-color 120ms ease-out, scale 90ms ease-out; -webkit-user-drag: none; }
a:active { scale: 0.96; }
a:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
#pill[data-act] #act { display: inline-flex; }
#act { padding: 0 10px; background: var(--inset); }
#act:hover { background: var(--menu); }
#pill[data-phase="ask"] #act { background: var(--accent); color: var(--paper); }
#pill[data-phase="ask"] #act:hover { filter: brightness(1.08); }
#pill[data-dismiss] #x { display: inline-flex; }
#x { width: 24px; justify-content: center; color: var(--muted); margin-left: -4px; }
#x:hover { background: var(--inset); color: var(--ink); }
#x svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
#more { position: absolute; inset: 0; height: auto; border-radius: inherit; }
#more:active { scale: 1; }
#pill[data-small] #more { display: block; }
`

const HUD_BODY = `<div id="slot"><div id="pill" role="status"><span id="mark"></span><span id="text"><span id="was"></span><span id="now"></span></span><a id="act" href="rove-presence:act" draggable="false"></a><a id="x" href="rove-presence:dismiss" draggable="false"><svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6"/></svg></a><a id="more" href="rove-presence:more" draggable="false"></a></div></div>`

const HUD_SCRIPT = `
const pill = document.getElementById("pill"), was = document.getElementById("was"), now = document.getElementById("now")
const act = document.getElementById("act"), x = document.getElementById("x"), more = document.getElementById("more")
let widthTimer = 0, wasTimer = 0, shown = "", small = false
function flag(el, name, on) { on ? el.setAttribute(name, "") : el.removeAttribute(name) }
function wide() { return pill.getBoundingClientRect().width }
function render(state) {
  const from = wide()
  const entering = !pill.hasAttribute("data-on")
  const said = state.text + "|" + (state.note || "")
  const old = [...now.childNodes].map((node) => node.cloneNode(true))
  pill.removeAttribute("data-cut")
  pill.setAttribute("data-phase", state.phase)
  flag(pill, "data-busy", state.busy)
  flag(pill, "data-act", state.action)
  flag(pill, "data-dismiss", state.dismiss)
  flag(pill, "data-small", state.small)
  flag(pill, "data-note", state.note)
  flag(pill, "data-full", state.full)
  if (state.tall) pill.style.setProperty("--tall", state.tall + "px")
  if (entering) document.body.setAttribute("data-side", state.side || "bottom")
  act.textContent = state.action || ""
  pill.title = state.title || ""
  x.title = state.dismiss || ""
  more.title = state.more || ""
  if (state.max) pill.style.maxWidth = state.max + "px"
  clearTimeout(widthTimer); clearTimeout(wasTimer)
  pill.style.width = ""
  was.replaceChildren()
  now.textContent = state.text
  if (state.note) {
    const b = document.createElement("b")
    b.textContent = state.note
    now.append(b)
    if (!state.full && state.all && b.scrollHeight > b.clientHeight + 1) {
      const a = document.createElement("a")
      a.id = "all"; a.href = "rove-presence:all"; a.draggable = false; a.textContent = state.all
      now.append(a)
    }
  }
  const to = wide()
  const grow = to >= from
  if (!entering && said !== shown) {
    const swap = !small || state.small
    if (swap) was.replaceChildren(...old)
    was.style.transition = now.style.transition = "none"
    was.style.opacity = "1"; now.style.opacity = "0"
    void now.offsetWidth
    was.style.transition = "opacity 70ms ease-in"
    now.style.transition = "opacity 120ms ease-out " + (swap ? 90 : 100) + "ms"
    was.style.opacity = ""; now.style.opacity = ""
    wasTimer = setTimeout(() => was.replaceChildren(), 240)
  }
  pill.removeAttribute("data-moving")
  if (!entering && Math.abs(to - from) > 0.5) {
    pill.style.setProperty("--wait", "0ms")
    pill.style.width = from + "px"
    void pill.offsetWidth
    pill.style.setProperty("--wait", grow ? "0ms" : "100ms")
    pill.style.width = to + "px"
    pill.setAttribute("data-moving", "")
    widthTimer = setTimeout(() => { pill.style.width = ""; pill.removeAttribute("data-moving") }, 300)
  }
  shown = said
  small = !!state.small
  pill.setAttribute("data-on", "")
  return { width: Math.ceil(to) + ${HUD_PAD * 2}, height: Math.ceil(pill.getBoundingClientRect().height) + ${HUD_PAD * 2} }
}
function leave(cut) {
  flag(pill, "data-cut", cut)
  pill.removeAttribute("data-on")
}
`

export const CURSOR_PAGE = page(CURSOR_STYLE, CURSOR_BODY, CURSOR_SCRIPT)
export const HUD_PAGE = page(HUD_STYLE, HUD_BODY, HUD_SCRIPT)
