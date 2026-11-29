import React from "react"

/** A row status as the stamp prints it. */
export const STATUS: Record<string, { label: string; color: string }> = {
  running: { label: "running", color: "var(--success)" },
  "needs-input": { label: "needs you", color: "var(--warning)" },
  attention: { label: "stopped", color: "var(--error)" },
  unseen: { label: "done", color: "var(--info)" },
  busy: { label: "busy", color: "var(--muted)" },
  idle: { label: "idle", color: "var(--subtle)" },
}

const CSS = `
.rc-head { display:flex; align-items:center; gap:8px; padding:12px 12px 6px; font:700 10.5px/1 var(--mono); letter-spacing:.14em; text-transform:uppercase; color:var(--muted); border-bottom:1px dashed var(--line); }
.rc-head button { all:unset; cursor:pointer; }
.rc-head button:focus-visible, .rc-item:focus-visible { outline:1px solid var(--line-active); outline-offset:-1px; }
.rc-item { all:unset; box-sizing:border-box; display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 10px; width:100%; padding:9px 12px 9px 14px; cursor:pointer; border-bottom:1px dashed var(--line); border-left:3px solid transparent; font:400 11px/1.3 var(--mono); color:var(--muted); }
.rc-item:hover { background:color-mix(in srgb, var(--ink) 4%, transparent); }
.rc-item[aria-current] { border-left-color:var(--ink); background:var(--inset); }
.rc-title { font:600 13px/1.3 var(--sans); color:var(--ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rc-price { display:flex; align-items:center; gap:5px; font-weight:700; font-size:10.5px; text-transform:uppercase; letter-spacing:.04em; white-space:nowrap; font-variant-numeric:tabular-nums; }
.rc-price i { width:6px; height:6px; border-radius:50%; background:currentColor; }
.rc-branch { grid-column:1 / -1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rc-dots { grid-column:1 / -1; display:flex; align-items:baseline; gap:6px; font-size:10.5px; white-space:nowrap; font-variant-numeric:tabular-nums; color:var(--ink); }
.rc-dots b { font-weight:400; color:var(--subtle); }
.rc-dots .rc-lead, .rc-line .rc-lead { flex:1; min-width:8px; border-bottom:1px dotted var(--line-active); transform:translateY(-3px); }
.rc-panel { display:flex; flex-direction:column; flex:1; min-height:0; }
.rc-well { flex:0 1 auto; max-height:62%; overflow:auto; padding:10px 14px 18px; background:var(--menu); border-bottom:var(--hairline) solid var(--line); }
.rc-sheet { margin:12px auto 0; max-width:420px; filter:drop-shadow(0 5px 7px color-mix(in srgb, #000 22%, transparent)); animation:rc-print .5s ease-out both; }
.rc-fold { all:unset; cursor:pointer; display:flex; width:100%; justify-content:space-between; font:700 10px/1 var(--mono); letter-spacing:.14em; text-transform:uppercase; color:var(--muted); }
.rc-paper { padding:18px 16px 28px; background:var(--rc-paper); color:var(--ink); font:400 11.5px/1.55 var(--mono); font-variant-numeric:tabular-nums;
  --rc-edge:conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) bottom / 10px 51% repeat-x, linear-gradient(#000 0 0) top / 100% 51% no-repeat; -webkit-mask:var(--rc-edge); mask:var(--rc-edge); }
.rc-brand { text-align:center; font-weight:700; letter-spacing:.3em; font-size:12px; }
.rc-sub { text-align:center; color:var(--muted); font-size:10px; letter-spacing:.08em; text-transform:uppercase; }
.rc-rule { margin:10px 0; border-top:1px dashed var(--line-active); }
.rc-rule.is-solid { border-top-style:solid; border-top-color:var(--ink); }
.rc-line { display:flex; align-items:baseline; gap:6px; }
.rc-line .rc-k { color:var(--muted); text-transform:uppercase; font-size:10px; letter-spacing:.06em; white-space:nowrap; }
.rc-line .rc-v { min-width:0; text-align:right; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rc-line .rc-subject { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rc-line .rc-sha { color:var(--muted); white-space:nowrap; }
.rc-total { font-weight:700; font-size:13px; }
.rc-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:14px; }
.rc-stamp { padding:4px 10px; border:3px double currentColor; border-radius:3px; font-weight:700; font-size:12px; letter-spacing:.12em; text-transform:uppercase; white-space:nowrap; transform:rotate(-4deg); animation:rc-stamp .35s .4s cubic-bezier(.3,1.6,.5,1) both; }
.rc-bars { display:flex; align-items:stretch; height:34px; gap:1px; }
.rc-bars i { background:var(--ink); }
.rc-id { margin-top:4px; text-align:right; font-size:9px; letter-spacing:.2em; color:var(--muted); }
@keyframes rc-print { from { clip-path:inset(0 0 100% 0); transform:translateY(-8px); } to { clip-path:inset(0); transform:none; } }
@keyframes rc-stamp { from { opacity:0; transform:rotate(-4deg) scale(1.6); } to { opacity:1; transform:rotate(-4deg) scale(1); } }
@media (prefers-reduced-motion: reduce) { .rc-sheet, .rc-stamp { animation:none; } }
`

/** The package's one stylesheet; React keeps a single copy however many rows draw it. */
export function Css() {
  return (
    <style href="rove-theme-receipt" precedence="default">
      {CSS}
    </style>
  )
}
