/** The phone: the mockup's sub-900px layout, with every touch target at least 40px tall. */
export const CSS_PHONE = `
.zen-root.zen-ptop { flex: none; width: 100%; background: var(--z-bg); color: var(--z-ink); font: 13px/1.5 var(--z-sans); position: relative; z-index: 30; }
.zen-pbar { height: 46px; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 0 16px; border-bottom: 1px solid var(--z-hair); }
.zen-pbar-right { display: flex; align-items: center; gap: 16px; }
.zen-pbar-right .zen-toggle { min-height: 40px; display: inline-flex; align-items: center; }
.zen-pbar-right .zen-cnt { font: 10.5px var(--z-mono); color: var(--z-ink3); }
.zen-pnav { height: 40px; display: flex; align-items: center; gap: 22px; padding: 0 20px; border-bottom: 1px solid var(--z-hair); white-space: nowrap; }
.zen-root .zen-pnav button { height: 40px; display: inline-flex; align-items: center; gap: 5px; position: relative; font-size: 12px; font-weight: 300; color: var(--z-ink3); transition: color .25s; }
.zen-root .zen-pnav button[aria-pressed="true"] { color: var(--z-ink); font-weight: 600; }
.zen-pnav button[aria-pressed="true"]::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 1px; background: var(--z-ink); }
.zen-root .zen-pnav button:disabled { color: var(--z-ink4); cursor: default; }
.zen-pnav .zen-cnt { font: 10.5px var(--z-mono); color: var(--z-ink4); }
.zen-pmore { position: relative; margin-left: auto; }
.zen-pmenu { position: absolute; right: -8px; top: 40px; min-width: 150px; display: flex; flex-direction: column; padding: 6px 0; background: var(--z-sheet); border: 1px solid var(--z-hair-strong); box-shadow: 0 8px 28px rgb(0 0 0 / 12%); z-index: 50; }
.zen-root .zen-pmenu button { height: 40px; padding: 0 16px; width: 100%; }
.zen-root .zen-pmenu button[aria-current="true"] { color: var(--z-ink); font-weight: 600; }

/* the list */
.zen-root.zen-plist { padding: 6px 20px 4px; background: var(--z-bg); }
[data-tp-pack$="zen"] .zen-plist .zen-search [data-tp-part="search"] { height: 40px; padding-bottom: 0; font-size: 16px; }
.zen-plist .zen-kbd { display: none; }
.zen-root.zen-plist .zen-new { min-height: 40px; display: inline-flex; align-items: center; }
.zen-plist .zen-pages { margin-top: 0; gap: 0 18px; }
.zen-root.zen-plist .zen-page { min-height: 40px; display: inline-flex; align-items: center; }
.zen-root.zen-ws.zen-pws { min-height: 40px; padding: 8px 20px 0; }
.zen-root.zen-pws .zen-ws-name { min-height: 32px; display: inline-flex; align-items: center; }
.zen-root.zen-pws .zen-ws-new { opacity: 1; min-width: 32px; min-height: 32px; display: inline-flex; align-items: center; justify-content: center; }
.zen-root.zen-row.zen-prow { min-height: 40px; justify-content: center; padding: 6px 20px; background: var(--z-bg); }
.zen-prow .zen-title { font-size: 13.5px; }
.zen-prow .zen-sline { margin-right: -20px; }
.zen-root.zen-pfoot { height: 40px; padding: 0 20px; background: var(--z-bg); }
.zen-root.zen-pfoot .zen-foot-link { min-height: 40px; display: inline-flex; align-items: center; }

.zen-root.zen-ppage { height: 48px; display: flex; align-items: center; padding: 0 20px; border-bottom: 1px solid var(--z-hair); background: var(--z-sheet); color: var(--z-ink); }
.zen-ppage .zen-h1 { font-size: 15px; }

/* the garden pane */
.zen-rtabs.zen-prtabs { height: 48px; padding: 0 20px; gap: 18px; background: var(--z-bg); color: var(--z-ink); font: 13px/1.5 var(--z-sans); }
.zen-prtabs .zen-rtab { min-height: 40px; }
.zen-root .zen-prtabs .zen-rtab:disabled { opacity: .45; cursor: default; }
.zen-prtabs .zen-rtab[aria-selected="true"] { position: relative; }
.zen-prtabs .zen-rtab[aria-selected="true"]::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--z-ink); }
.zen-root.zen-pgarden { flex: 1; min-height: 0; }
`
