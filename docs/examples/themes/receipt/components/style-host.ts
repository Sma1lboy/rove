/**
 * Rove's own controls (transcript, composer, search, decision) restyled through their `data-tp-part` marks into
 * the receipt look: a teletype log with prompt slips, bulleted tool rows with path chips and printout boxes.
 */
const P = `:root[data-tp-pack$="receipt"]`
const T = `${P} .rc-log [data-tp-part`

export const HOST_CSS = `
/* the log */
${P} .rc-log { display: flex; flex-direction: column; padding: 0; overflow: hidden; }
${T}="transcript"] { flex: 1; min-height: 0; font: 12.5px/1.68 var(--rc-mono); color: var(--rc-term-ink); }
${T}="transcript-thread"] { padding: 6px 16px 16px; }
${T}="transcript-bar"] { border-bottom: 1px dashed var(--line); font: 500 10.5px var(--rc-mono); }
${T}="entry"] { border-left: 0; padding: 0; margin-top: 10px; }
${T}="entry-head"] { font: 500 10px var(--rc-mono); letter-spacing: .04em; color: var(--rc-term-muted); margin-bottom: 2px; }
${T}="entry-who"] { text-transform: uppercase; color: var(--rc-subtle); }
${T}="entry"][data-role="assistant"] { font: 13px/1.6 var(--rc-sans); }
${T}="entry"][data-role="assistant"] code { font: 11.5px var(--rc-mono); padding: 1px 5px; border-radius: 4px; background: color-mix(in srgb, var(--rc-cmd) 11%, transparent); color: var(--rc-cmd); }
/* the user's prompt: a slip with the engine's edge */
${T}="entry"][data-role="user"] { padding: 7px 10px 8px 12px; border-radius: 6px; background: color-mix(in srgb, var(--inset) 55%, transparent); border-left: 2.5px solid var(--rc-eng-cur, var(--accent)); font: 12.5px/1.6 var(--rc-sans); color: var(--rc-ink-strong); }
${T}="entry"][data-role="user"] [data-tp-part="entry-who"] { color: var(--rc-eng-cur, var(--accent)); }
${T}="entry"][data-role="user"] [data-tp-part="entry-who"]::before { content: "❯ "; font-weight: 700; }
/* thinking: the dashed summary box */
${T}="thinking"] { margin: 6px 0 8px; padding: 6px 10px; border-radius: 5px; border: 1px dashed var(--line); background: color-mix(in srgb, var(--inset) 36%, transparent); font: 11.5px/1.6 var(--rc-mono); color: var(--rc-term-muted); }
${T}="tools-summary"] { font: 500 10.5px var(--rc-mono); color: var(--rc-subtle); margin: 4px 0 2px; }
/* a tool call: bullet, verb, path chip, duration */
${T}="tool-line"] { display: flex; align-items: baseline; gap: 8px; margin: 5px 0; font: 12px/1.6 var(--rc-mono); color: var(--rc-term-ink); }
${T}="tool-line"]::before { content: ""; width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--rc-add); transform: translateY(-1px); }
${T}="tool"][data-failed="true"] [data-tp-part="tool-line"]::before { background: var(--rc-rem); }
${T}="tool-name"] { font-weight: 700; color: var(--rc-ink-strong); }
${T}="tool-arg"] { flex: 0 1 auto; min-width: 0; color: var(--rc-cmd); background: color-mix(in srgb, var(--rc-cmd) 10%, transparent); padding: 0 5px; border-radius: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${T}="tool-time"] { margin-left: auto; padding-left: 8px; flex: none; font-size: 10.5px; color: var(--rc-term-muted); }
/* what a call printed: the printout box; a failed call gets a red edge */
${T}="tool-full"] { margin: 2px 0 4px 15px; padding: 2px 0 2px 9px; border: 0; border-left: 1px dashed var(--line-active); border-radius: 0; background: none; font: 11px/1.5 var(--rc-mono); color: var(--rc-subtle); max-height: 6em; }
${T}="tool-output"] { margin: 4px 0 8px 15px; padding: 7px 10px; border: 0; border-radius: 5px; background: color-mix(in srgb, var(--inset) 38%, transparent); font: 11.5px/1.6 var(--rc-mono); color: var(--rc-term-muted); max-height: 12em; }
${T}="tool"][data-failed="true"] [data-tp-part="tool-output"] { border-left: 2.5px solid var(--rc-rem); background: color-mix(in srgb, var(--rc-rem) 7%, transparent); color: var(--rc-rem); }
/* the whole argument again is noise when the row's chip and a printout or diff already say it */
${T}="tool"]:has([data-tp-part="tool-output"], [data-tp-part="tool-edit"]) [data-tp-part="tool-full"] { display: none; }
/* copy: on hover on a desktop, gone on a phone (long-press copies there) */
${T}="entry-copy"] { font: 500 10px var(--rc-mono); color: var(--rc-subtle); }
@media (max-width: 560px) { ${T}="entry-copy"] { display: none; } }
/* an edit: the diff card */
${T}="tool-edit"] { margin: 4px 0 10px 15px; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; font: 11.5px/1.55 var(--rc-mono); background: none; }
${T}="tool-edit"] [data-line] { display: block; padding: 0 10px; }
${T}="tool-edit"] [data-line="add"] { background: var(--rc-add-bg); color: var(--rc-add); }
${T}="tool-edit"] [data-line="del"] { background: var(--rc-rem-bg); color: var(--rc-rem); }
/* a harness notice: one dashed line */
${T}="notice"] { margin-top: 8px; border: 1px dashed var(--line); border-radius: 5px; background: none; }
${T}="notice"] > summary { font: 500 10.5px var(--rc-mono); color: var(--rc-term-muted); }

/* the composer: a flat slip in the shell's footer, the send button inked */
${P} .rc-composer { align-items: center; padding: 6px 12px; }
${P} .rc-composer [data-tp-part="composer"] { flex: 1; min-width: 0; height: auto; padding: 0; }
${P} .rc-composer [data-tp-part="composer-row"] { border-radius: 6px; border: 1px solid var(--rc-line-faint); background: var(--rc-term-bg); box-shadow: none; backdrop-filter: none; }
${P} .rc-composer [data-tp-part="composer-row"]:focus-within { border-color: var(--line-active); }
/* the row shows focus; the field itself takes no outline from the package's own :focus-visible rule */
${P} .rc-composer [data-tp-part="composer-input"]:focus-visible { outline: none; }
${P} .rc-composer [data-tp-part="composer-field"] { border: 0; box-shadow: none; outline: none; }
${P} .rc-composer [data-tp-part="composer-input"] { font: 12.5px/1.5 var(--rc-mono); color: var(--rc-ink-strong); }
${P} .rc-composer [data-tp-part="composer-attach"] { color: var(--ink); border-radius: 5px; }
${P} .rc-composer [data-tp-part="composer-attach"]:hover { background: var(--inset); }
${P} .rc-composer [data-tp-part="composer-attachments"] { gap: 6px; padding: 6px 6px 0; }
${P} .rc-composer [data-tp-part="composer-attachments"] img { border-radius: 4px; border: 1px solid var(--line); }
${P} .rc-composer [data-tp-part="composer-send"] { border-radius: 5px; background: var(--ink); color: var(--rc-pane); font: 700 11px var(--rc-mono); box-shadow: none; }

/* the rail's search: Rove's field inside the receipt's slot */
${P} .rc-search [data-tp-part="search"] { flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; background: none; box-shadow: none; font: 500 11.5px var(--rc-sans); color: var(--ink); outline: none; }

/* a decision's answers: stamps */
${P} .rc-decision [data-tp-part="decision"] { display: flex; flex-wrap: wrap; gap: 6px; }
${P} .rc-decision [data-tp-part="decision-option"] { padding: 5px 10px; border-radius: 5px; font: 700 11px var(--rc-mono); color: var(--rc-red); background: none; border: 2px solid currentColor; transform: rotate(-1deg); }
${P} .rc-decision [data-tp-part="decision-option"][data-recommended="true"] { background: var(--rc-red); border-color: var(--rc-red); color: #fff; }
${P} .rc-decision [data-tp-part="decision-input"] { flex: 1; min-width: 0; border-radius: 4px; border: 1px solid var(--line); background: var(--rc-receipt); font: 11px var(--rc-mono); }
`
