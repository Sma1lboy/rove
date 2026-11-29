import React from "react"

/** What each row status reads as: a word at the right, a colour, a weight for the title. */
export const STATUS: Record<string, { label: string; color: string; weight: number }> = {
  running: { label: "", color: "var(--success)", weight: 500 },
  "needs-input": { label: "needs you", color: "var(--warning)", weight: 650 },
  attention: { label: "stopped", color: "var(--error)", weight: 500 },
  unseen: { label: "done", color: "var(--info)", weight: 500 },
  busy: { label: "busy", color: "var(--muted)", weight: 400 },
  idle: { label: "", color: "var(--subtle)", weight: 400 },
}

const CSS = `
.zen-head { display:flex; align-items:center; gap:10px; width:100%; padding:18px 14px 6px 16px; font:500 10px/1 var(--mono); letter-spacing:.22em; text-transform:uppercase; color:var(--subtle); }
.zen-head button { all:unset; cursor:pointer; }
.zen-head button:focus-visible, .zen-row:focus-visible { outline:1px solid var(--line-active); outline-offset:-1px; }
.zen-head .zen-rule { flex:1; height:0; border-top:var(--hairline) solid var(--line); }
.zen-head .zen-new { opacity:0; padding:0 2px; font-size:13px; letter-spacing:0; transition:opacity .2s; }
.zen-head:hover .zen-new, .zen-head .zen-new:focus-visible { opacity:1; }
.zen-row { all:unset; box-sizing:border-box; position:relative; display:grid; grid-template-columns:14px minmax(0,1fr) auto; align-items:center; column-gap:10px; row-gap:5px; width:100%; padding:10px 14px 10px 16px; cursor:pointer; font:400 13px/1.3 var(--sans); color:var(--muted); }
.zen-row:hover .zen-title { color:var(--ink); }
.zen-title { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:color .2s; }
.zen-state { font:400 10.5px/1 var(--mono); color:var(--subtle); white-space:nowrap; }
.zen-sub { grid-column:2 / -1; display:flex; gap:8px; font:400 10.5px/1 var(--mono); color:var(--subtle); white-space:nowrap; overflow:hidden; }
.zen-sub .zen-branch { overflow:hidden; text-overflow:ellipsis; }
.zen-dot { justify-self:center; width:9px; height:9px; border-radius:50%; border:1px solid var(--zen-engine); box-sizing:border-box; display:grid; place-items:center; }
.zen-dot::after { content:""; width:3px; height:3px; border-radius:50%; background:var(--zen-engine); }
.zen-row[data-status="idle"] .zen-dot { border-color:transparent; }
.zen-row[data-status="idle"] .zen-dot::after { opacity:.45; }
.zen-row[data-status="running"] .zen-dot { animation:zen-breathe 2.8s ease-in-out infinite; }
.zen-row[data-status="needs-input"] .zen-dot, .zen-row[data-status="attention"] .zen-dot { width:11px; height:11px; }
.zen-row[data-status="attention"] .zen-dot { border-radius:1px; transform:rotate(45deg); width:7px; height:7px; border-color:var(--error); }
.zen-row[data-status="attention"] .zen-dot::after { background:var(--error); width:1px; height:1px; }
.zen-line { position:absolute; left:40px; right:14px; bottom:0; height:0; border-top:1px solid var(--zen-engine); transform-origin:left center; animation:zen-spring .7s cubic-bezier(.3,1.7,.5,1) both; }
@keyframes zen-breathe { 0%,100% { box-shadow:0 0 0 0 color-mix(in srgb, var(--zen-engine) 0%, transparent); opacity:.7; } 50% { box-shadow:0 0 0 4px color-mix(in srgb, var(--zen-engine) 22%, transparent); opacity:1; } }
@keyframes zen-spring { 0% { transform:scaleX(.2) translateY(-3px); opacity:0; } 55% { transform:scaleX(1.02) translateY(1px); opacity:1; } 100% { transform:none; } }
.zen-tabs { display:flex; align-items:baseline; gap:10px; padding:14px 14px 0 16px; font:500 10px/1 var(--mono); letter-spacing:.22em; text-transform:uppercase; color:var(--ink); }
.zen-tabs .zen-tab { padding-bottom:9px; border-bottom:1px solid var(--ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.zen-tabs .zen-rule { flex:1; align-self:flex-end; border-bottom:var(--hairline) solid var(--line); }
.zen-tabs button { all:unset; cursor:pointer; padding:0 2px 9px; color:var(--subtle); letter-spacing:0; font-size:13px; }
.zen-tabs button:hover { color:var(--ink); }
@media (prefers-reduced-motion: reduce) { .zen-dot, .zen-line { animation:none !important; } }
`

/** The package's one stylesheet; React keeps a single copy however many rows draw it. */
export function Css() {
  return (
    <style href="rove-theme-zen" precedence="default">
      {CSS}
    </style>
  )
}
