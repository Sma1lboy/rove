import React from "react"

/** A row status as a lane draws it. */
export const STATE: Record<string, { label: string; color: string }> = {
  running: { label: "running", color: "var(--success)" },
  "needs-input": { label: "waiting for you", color: "var(--warning)" },
  attention: { label: "stopped", color: "var(--error)" },
  unseen: { label: "finished", color: "var(--info)" },
  busy: { label: "busy", color: "var(--muted)" },
  idle: { label: "idle", color: "var(--subtle)" },
}

const CSS = `
.sl-row { all:unset; box-sizing:border-box; display:grid; grid-template-columns:minmax(0,1fr) auto; gap:5px 8px; width:calc(100% - 12px); margin:0 6px 6px; padding:8px 10px 8px 12px; cursor:pointer; border:1px solid var(--line); border-left:3px solid var(--sl-engine); border-radius:var(--radius-sm); background:var(--surface); font:400 10.5px/1.2 var(--mono); color:var(--muted); }
.sl-row:hover { border-color:var(--line-active); border-left-color:var(--sl-engine); }
.sl-row:focus-visible { outline:1px solid var(--accent); }
.sl-row[aria-current] { border-color:var(--sl-engine); background:color-mix(in srgb, var(--sl-engine) 12%, var(--surface)); }
.sl-title { font:600 12.5px/1.3 var(--sans); color:var(--ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sl-chip { padding:2px 6px; border-radius:var(--radius-xs); border:1px solid color-mix(in srgb, currentColor 45%, transparent); background:color-mix(in srgb, currentColor 12%, transparent); font-weight:700; white-space:nowrap; }
.sl-meta { grid-column:1 / -1; display:flex; gap:8px; white-space:nowrap; overflow:hidden; }
.sl-meta span:first-child { overflow:hidden; text-overflow:ellipsis; }
.sl-stats { grid-column:1 / -1; display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:6px; }
.sl-stats span { padding:4px 0; text-align:center; border-radius:var(--radius-xs); background:color-mix(in srgb, var(--ink) 6%, transparent); color:var(--ink); }
.sl-panel { display:flex; flex-direction:column; flex:1; min-height:0; }
.sl-top { flex:0 1 auto; max-height:66%; overflow:auto; border-bottom:var(--hairline) solid var(--line); background:var(--surface); font:400 10.5px/1.2 var(--mono); color:var(--muted); }
.sl-bar { position:sticky; top:0; z-index:2; display:flex; align-items:center; gap:10px; padding:7px 10px; background:var(--surface); border-bottom:var(--hairline) solid var(--line); }
.sl-bar button { all:unset; cursor:pointer; padding:3px 7px; border-radius:var(--radius-xs); }
.sl-bar button[aria-pressed="true"] { background:var(--inset); color:var(--ink); font-weight:700; }
.sl-bar .sl-name { font-weight:700; letter-spacing:.12em; text-transform:uppercase; }
.sl-legend { display:flex; flex-wrap:wrap; gap:4px 12px; padding:7px 10px; }
.sl-legend i, .sl-lane-label i { display:inline-block; width:8px; height:8px; margin-right:5px; border-radius:2px; background:currentColor; }
.sl-grid { --sl-label:38%; position:relative; }
.sl-ruler, .sl-lane { display:grid; grid-template-columns:var(--sl-label) minmax(0,1fr); align-items:center; }
.sl-ruler { height:22px; border-bottom:var(--hairline) solid var(--line); }
.sl-ruler .sl-ticks { position:relative; height:100%; }
.sl-ruler .sl-ticks span { position:absolute; top:5px; transform:translateX(-50%); }
.sl-ruler .sl-ticks span:last-child { transform:translateX(-100%); color:var(--ink); font-weight:700; }
.sl-group { padding:8px 10px 3px; letter-spacing:.12em; text-transform:uppercase; color:var(--subtle); }
.sl-lane { all:unset; box-sizing:border-box; cursor:pointer; display:grid; grid-template-columns:var(--sl-label) minmax(0,1fr); align-items:center; width:100%; height:34px; border-bottom:var(--hairline) solid color-mix(in srgb, var(--line) 60%, transparent); }
.sl-lane:hover, .sl-lane[aria-current] { background:color-mix(in srgb, var(--ink) 5%, transparent); }
.sl-lane[aria-current] { box-shadow:inset 3px 0 0 var(--sl-engine); }
.sl-lane-label { display:flex; align-items:center; min-width:0; padding:0 8px 0 10px; color:var(--ink); font:500 11.5px/1.2 var(--sans); }
.sl-lane-label span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sl-track { position:relative; height:100%; background:repeating-linear-gradient(90deg, transparent 0 calc(25% - 1px), color-mix(in srgb, var(--line) 70%, transparent) calc(25% - 1px) 25%); }
.sl-track::before { content:""; position:absolute; left:0; right:0; top:50%; border-top:1px dashed color-mix(in srgb, var(--line-active) 50%, transparent); }
.sl-seg { position:absolute; top:7px; bottom:7px; min-width:4px; padding:0 5px; box-sizing:border-box; display:flex; align-items:center; overflow:hidden; white-space:nowrap; border-radius:4px; border:1px solid var(--sl-c); background:color-mix(in srgb, var(--sl-c) 24%, var(--surface)); color:var(--ink); font-size:10px; }
.sl-seg[data-kind="needs-input"] { background:repeating-linear-gradient(135deg, color-mix(in srgb, var(--sl-c) 34%, var(--surface)) 0 5px, color-mix(in srgb, var(--sl-c) 14%, var(--surface)) 5px 10px); }
.sl-seg[data-live]::after { content:""; position:absolute; right:-1px; top:-1px; bottom:-1px; width:3px; background:var(--sl-c); }
.sl-seg[data-live][data-kind="running"]::after { animation:sl-blink 1.4s ease-in-out infinite; }
.sl-now { position:absolute; top:22px; bottom:0; right:0; border-right:1px solid var(--warning); pointer-events:none; }
@keyframes sl-blink { 50% { opacity:.25; } }
@media (prefers-reduced-motion: reduce) { .sl-seg::after { animation:none !important; } }
@media (max-width: 560px) { .sl-grid { --sl-label:34%; } }
`

/** The package's one stylesheet; React keeps a single copy however many rows draw it. */
export function Css() {
  return (
    <style href="rove-theme-swimlane" precedence="default">
      {CSS}
    </style>
  )
}
