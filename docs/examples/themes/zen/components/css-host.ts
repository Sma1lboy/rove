/**
 * Rove's own controls in the centre (transcript, composer, decision answers), restyled through their
 * `data-tp-part` marks into the mockup's plain type: prompts behind a "›", tool calls as one hair-ruled line,
 * thinking in italics, output in small mono, the composer a bare line.
 */
const P = '[data-tp-pack$="zen"] .zen-body'
export const CSS_HOST = `
${P} .zen-stage { flex: 1; min-height: 0; display: flex; flex-direction: column; }
${P} [data-tp-part="transcript"] { flex: 1; min-height: 0; background: transparent; font: 13px/1.78 var(--z-sans); color: var(--z-ink); }
${P} [data-tp-part="transcript-thread"] { padding: 24px 38px 26px 34px; scrollbar-width: none; }
${P} [data-tp-part="transcript-thread"]::-webkit-scrollbar { display: none; }

/* entries: no cards, no names; the time only on hover */
${P} [data-tp-part="entry"] { margin: 0 0 15px; padding: 0; border: 0; background: transparent; box-shadow: none; max-width: none; }
${P} [data-tp-part="entry-head"] { height: 0; overflow: visible; margin: 0; position: relative; opacity: 0; transition: opacity .2s; }
${P} [data-tp-part="entry"]:hover [data-tp-part="entry-head"] { opacity: 1; }
${P} [data-tp-part="entry-head"] > * { position: relative; top: -14px; font: 10px var(--z-mono); color: var(--z-ink4); }
${P} [data-tp-part="entry-who"] { display: none; }
${P} [data-tp-part="entry"][data-role="assistant"] { font: 13px/1.78 var(--z-sans); }
${P} [data-tp-part="entry"][data-role="assistant"] [data-tp-part="entry-text"] { max-width: 66ch; }
${P} [data-tp-part="entry-text"] p { margin: 0 0 .6em; }
${P} [data-tp-part="entry-text"] p:last-child { margin-bottom: 0; }
${P} [data-tp-part="entry"][data-role="assistant"] code, ${P} [data-tp-part="entry"][data-role="user"] code { font: 11.5px var(--z-mono); background: transparent; border: 0; border-bottom: 1px solid var(--z-hair-strong); border-radius: 0; padding: 0 2px; }
${P} [data-tp-part="entry"][data-role="user"] { position: relative; padding: 0 0 10px 20px; border-bottom: 1px solid var(--z-hair-soft); font: 500 12.2px/1.76 var(--z-mono); color: var(--z-ink); background: transparent; }
${P} [data-tp-part="entry"][data-role="user"]::before { content: "›"; position: absolute; left: 0; top: 0; font: 600 13px/1.76 var(--z-mono); color: var(--tp-engine-color, var(--accent)); }
${P} [data-tp-part="entry"][data-role="user"] ol, ${P} [data-tp-part="entry"][data-role="user"] ul { padding-left: 1.4em; margin: 2px 0; }

/* thinking: an italic aside on a hairline */
${P} [data-tp-part="thinking"] { margin: 0 0 12px; padding: 0 0 0 16px; border: 0; border-left: 1px solid var(--z-hair); border-radius: 0; background: transparent; font: italic 11.5px/1.7 var(--z-mono); color: var(--z-ink3); }

/* tool calls: dot, verb, argument, time on one line; output and edits indented under it */
${P} [data-tp-part="tools-fold"] { margin: 0 0 4px; border: 0; background: transparent; }
/* the mockup lists a turn's calls flat: the fold opens by itself (show.open), so its count line goes */
${P} [data-tp-part="tools-summary"] { display: none; }
${P} [data-tp-part="tool"] { margin: 0 0 12px; padding: 0 0 0 16px; border: 0; border-left: 1px solid var(--z-hair); border-radius: 0; background: transparent; font: 12px/1.76 var(--z-mono); }
${P} [data-tp-part="tool-line"] { display: flex; align-items: center; gap: 9px; min-width: 0; padding: 0; background: transparent; list-style: none; cursor: pointer; }
${P} [data-tp-part="tool-line"]::-webkit-details-marker { display: none; }
${P} [data-tp-part="tool-line"]::before { content: ""; width: 5px; height: 5px; border-radius: 50%; flex: none; background: var(--tp-engine-color, var(--accent)); }
${P} [data-tp-part="tool"][data-failed] > summary::before { background: var(--z-err); }
${P} [data-tp-part="tool-name"] { font: 600 12px var(--z-mono); color: var(--z-ink); flex: none; }
${P} [data-tp-part="tool"][data-failed] [data-tp-part="tool-name"] { color: var(--z-err); }
${P} [data-tp-part="tool-arg"] { color: var(--z-ink2); min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${P} [data-tp-part="tool-time"] { margin-left: auto; flex: none; font: 10.5px var(--z-mono); color: var(--z-ink4); }
${P} [data-tp-part="tool-full"] { display: none; }
${P} [data-tp-part="tool-output"] { margin: 4px 0 0 14px; padding: 0; border: 0; background: transparent; font: 11.5px/1.6 var(--z-mono); color: var(--z-ink2); white-space: pre-wrap; word-break: break-word; max-height: 4.8em; overflow: hidden; }
${P} [data-tp-part="tool-output"][data-failed] { color: var(--z-err); }
${P} [data-tp-part="tool-edit"] { margin: 6px 0 0 14px; padding: 0; border: 0; background: transparent; font: 11.5px/1.64 var(--z-mono); color: var(--z-ink3); }
${P} [data-tp-part="tool-edit"] [data-line="add"] { background: var(--z-add-bg); color: var(--z-ok); box-shadow: inset 1.5px 0 var(--z-ok); }
${P} [data-tp-part="tool-edit"] [data-line="del"] { background: var(--z-rem-bg); color: var(--z-err); box-shadow: inset 1.5px 0 var(--z-err); }

/* harness notices: one quiet line */
${P} [data-tp-part="notice"] { margin: 0 0 12px; padding: 0 0 0 16px; border: 0; border-left: 1px solid var(--z-hair); border-radius: 0; background: transparent; font: 11px/1.7 var(--z-mono); color: var(--z-ink3); }
${P} [data-tp-part="notice"] > summary { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* the composer: a bare line behind the engine-coloured sigil */
${P} .zen-composer { flex: none; display: flex; align-items: flex-end; gap: 12px; padding: 6px 34px; border-top: 1px solid var(--z-hair); background: var(--z-sheet); }
/* the sigil sits on the field's text line, under any attached pictures */
${P} .zen-composer > .zen-sigil { color: var(--tp-engine-color, var(--accent)); flex: none; line-height: 22px; padding-bottom: 17px; }
${P} .zen-composer > :not(.zen-sigil) { flex: 1; min-width: 0; }
${P} [data-tp-part="composer"] { min-height: 0; padding: 0; }
${P} [data-tp-part="composer-row"] { border: 0; border-radius: 0; background: transparent; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; padding: 0; }
${P} [data-tp-part="composer-attach"] { color: var(--z-ink4); background: transparent; }
${P} [data-tp-part="composer-attach"]:hover { color: var(--z-ink); }
${P} [data-tp-part="composer-input"] { font: 12.5px/22px var(--z-mono); color: var(--z-ink); }
${P} [data-tp-part="composer-input"]::placeholder { color: var(--z-ink4); }
${P}.zen-narrow .zen-composer { padding: 4px 18px; }
${P}.zen-narrow [data-tp-part="composer-input"] { font-size: 16px; }
${P}.zen-narrow [data-tp-part="transcript-thread"] { padding: 18px; }

/* decisions: the question as a waiting line, the answers as underlined words */
${P} .zen-decisions { flex: none; padding: 4px 38px 10px 34px; }
${P} .zen-decision { padding-top: 10px; border-top: 1px solid var(--z-hair-soft); }
${P} [data-tp-part="decision"] { gap: 10px 22px; margin-top: 10px; }
${P} [data-tp-part="decision-option"] { border: 0; border-bottom: 1px solid var(--z-hair-strong); border-radius: 0; background: transparent; padding: 0 0 2px; font: 500 12px var(--z-sans); color: var(--z-ink); }
${P} [data-tp-part="decision-option"]::before { content: "→ "; }
${P} [data-tp-part="decision-option"][data-recommended] { font-weight: 600; border-bottom-color: var(--z-ink); }
${P} [data-tp-part="decision-option"]:hover { background: transparent; border-bottom-color: var(--z-ink); }
`
