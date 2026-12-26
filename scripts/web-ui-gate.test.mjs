import assert from "node:assert/strict"
import { test } from "node:test"
import { check, checkButtons, checkIcons, tablerNames } from "./web-ui-gate.mjs"

const diff = (file, ...lines) => `+++ b/${file}\n${lines.join("\n")}\n`

test("tailwind.css is the only stylesheet", () => {
  assert.deepEqual(check("", ["packages/rove-web/src/tailwind.css"]), [])
  assert.equal(check("", ["packages/rove-web/src/tailwind.css", "packages/rove-web/src/new.css"]).length, 1)
})

test("tailwind.css takes tokens, reset, xterm and at-rules, not a component's class", () => {
  const sheet = (...l) => check(diff("packages/rove-web/src/tailwind.css", ...l))
  assert.equal(sheet("+.muted {").length, 1)
  assert.equal(sheet("+  --paper: light-dark(#fff, #000);").length, 1)
  assert.deepEqual(sheet("+.term-host .xterm {", "+  --ink: #000;", "+@utility x {", "+  &:hover {", "+  50% {"), [])
})

test("moving a raw button is net zero; adding one outside src/ui is not", () => {
  const moved = diff("packages/rove-web/src/x.tsx", '-<button type="button">', '+<button type="button" className="a">')
  assert.deepEqual(check(moved), [])
  assert.equal(check(diff("packages/rove-web/src/x.tsx", '+<button type="button">')).length, 1)
  assert.deepEqual(check(diff("packages/rove-web/src/ui/button.tsx", '+<button type="button">')), [])
  assert.deepEqual(
    check(diff("packages/rove-web/src/x.tsx", '+<button type="button"> {/* ui-ok: native file input */}')),
    [],
  )
})

test("arbitrary values only inside src/ui", () => {
  assert.equal(check(diff("packages/rove-web/src/x.tsx", '+<div className="px-[13px] text-ink">')).length, 1)
  assert.deepEqual(check(diff("packages/rove-web/src/ui/b.tsx", "+  \"touch:after:content-['']\"")), [])
  assert.deepEqual(check(diff("packages/rove-web/src/x.tsx", "+const a = rows[i - 1]")), [])
})

test("choices and errors come from the shared pieces", () => {
  const bad = (file, l) => check(diff(`packages/rove-web/src/${file}`, l)).length
  assert.equal(bad("x.tsx", "+<select value={at}>"), 1)
  assert.equal(bad("x.tsx", '+<div role="radiogroup">'), 1)
  assert.equal(bad("x.tsx", '+<p className="m-0 text-error">'), 1)
  assert.equal(bad("x.tsx", "+<Select value={at}>"), 0)
  assert.equal(bad("ui/controls/chip-row.tsx", '+<div role="radiogroup">'), 0)
})

test("the two colour names that changed meaning are refused as text or line colours", () => {
  const bad = (l) => check(diff("packages/rove-web/src/x.tsx", l)).length
  assert.equal(bad('+<p className="text-muted">'), 1)
  assert.equal(bad('+<p className="hover:border-accent">'), 1)
  assert.equal(bad('+<p className="bg-accent text-muted-foreground border-primary">'), 0)
})

test("hover selectors that stick on touch, transition-all and a bare outline-none are refused", () => {
  const bad = (l) => check(diff("packages/rove-web/src/x.tsx", l)).length
  assert.equal(bad('+<div className="[&:hover]:bg-rise">'), 1)
  assert.equal(bad('+<div className="transition-all">'), 1)
  assert.equal(bad('+<input className="outline-none">'), 1)
  assert.equal(bad('+<input className="outline-none focus-visible:ring-1">'), 0)
})

test("typed symbol glyphs in TSX are refused, including under src/ui", () => {
  assert.equal(check(diff("packages/rove-web/src/ui/x.tsx", "+            +")).length, 1)
  assert.equal(check(diff("packages/rove-web/src/x.tsx", '+<span className="a">+</span>')).length, 1)
  assert.equal(check(diff("packages/rove-web/src/x.tsx", '+<button type="button">×</button>')).length, 2)
  assert.equal(check(diff("packages/rove-web/src/ui/x.tsx", "+<span>+</span> {/* ui-ok: diff sign */}")).length, 0)
})

test("undefined Tailwind text-* sizes are refused everywhere, including src/ui", () => {
  assert.equal(
    check(diff("packages/rove-web/src/ui/transcript.ts", '+export const X = "text-xs text-error"')).length,
    1,
  )
  assert.equal(check(diff("packages/rove-web/src/x.tsx", '+<p className="hover:text-sm" />')).length, 1)
  assert.deepEqual(check(diff("packages/rove-web/src/ui/transcript.ts", '+export const X = "text-meta text-body"')), [])
  assert.deepEqual(check(diff("packages/rove-web/src/ui/text.ts", '+export const X = "text-size-meta"')), [])
})

test("raw IconChevron and numeric icon size={} are refused outside src/ui", () => {
  assert.equal(check(diff("packages/rove-web/src/x.tsx", '+<IconChevronRight className="size-3" />')).length, 1)
  assert.equal(check(diff("packages/rove-web/src/x.tsx", '+<IconPhotoOff size={14} aria-hidden="true" />')).length, 1)
  assert.deepEqual(check(diff("packages/rove-web/src/ui/chevron.tsx", '+<IconChevronDown className="size-2.5" />')), [])
  assert.deepEqual(check(diff("packages/rove-web/src/x.tsx", "+<IconChevronLeft /> {/* ui-ok: browser back */}")), [])
})

test("net-new raw <details> outside src/ui is refused; edits and consolidation pass", () => {
  assert.equal(check(diff("packages/rove-web/src/transcript/transcript-parts.tsx", '+<details className="a">')).length, 1)
  assert.deepEqual(
    check(diff("packages/rove-web/src/transcript/transcript-parts.tsx", '-<details className="a">', '+<details className="b">')),
    [],
  )
  assert.deepEqual(check(diff("packages/rove-web/src/ui/fold.tsx", '+<details className="a">')), [])
  assert.deepEqual(check(diff("packages/rove-web/src/x.tsx", "+<details> {/* ui-ok: one-off log */}")), [])
})

test("a delayed fade-in that starts from opacity-0 never shows, so it is refused", () => {
  const ui = (l) => check(diff("packages/rove-web/src/ui/transcript.ts", l)).length
  assert.equal(ui('+  "opacity-0 motion-safe:animate-[fade-in_200ms_ease-out_300ms_forwards]"'), 1)
  assert.equal(ui('+  "motion-safe:animate-[fade-in_200ms_ease-out_300ms_both]"'), 0)
})

test(":has() asks for a position only together with a tag name", () => {
  const ui = (l) => check(diff("packages/rove-web/src/ui/bar.ts", l)).length
  assert.equal(ui('+  "has-[>:last-child>:nth-child(2)]:px-2"'), 1)
  assert.equal(ui('+  "[&:has(>:first-child)]:px-2"'), 1)
  assert.equal(ui('+  "has-[>[data-bar-end]>button~button]:px-2"'), 0)
  assert.equal(ui('+  "has-[>button]:first:px-2"'), 0)
})

test("only the icon registry imports Tabler; a file that already does may not add names", () => {
  const icons = (file, before, after) => checkIcons([{ file, before, after, added: new Set() }])
  const old = 'import { IconCopy, type Icon as TablerIcon } from "@tabler/icons-react"'
  assert.deepEqual([...tablerNames(old)], ["IconCopy", "Icon"])
  assert.equal(icons("packages/rove-web/src/x.tsx", "", 'import { IconX } from "@tabler/icons-react"').length, 1)
  assert.equal(
    icons("packages/rove-ui/src/x.tsx", old, 'import {\n  IconCopy,\n  IconX,\n} from "@tabler/icons-react"').length,
    1,
  )
  assert.deepEqual(icons("packages/rove-web/src/x.tsx", old, 'import { IconCopy } from "@tabler/icons-react"'), [])
  assert.deepEqual(icons("packages/rove-ui/src/icon.tsx", "", 'import { IconX } from "@tabler/icons-react"'), [])
})

test("<Icon> takes its size from the size prop only, even when the tag spans lines", () => {
  const tag = (after, added) =>
    checkIcons([{ file: "packages/rove-web/src/x.tsx", before: "", after, added: new Set(added) }])
  assert.equal(tag('<Icon\n  name="copy"\n  className="size-4"\n/>', [3]).length, 1)
  assert.equal(tag('<Icon name="copy" stroke={1.5} />', [1]).length, 1)
  assert.deepEqual(tag('<Icon name="copy" size="sm" className="text-primary -rotate-90" />', [1]), [])
  assert.deepEqual(tag('<Icon name="copy" className="size-4" />', []), [])
})

test("Nerd Font characters are refused in rove-web and rove-ui", () => {
  assert.equal(check(diff("packages/rove-web/src/x.ts", '+const pr = "\\u{f407}"')).length, 1)
  assert.equal(check(diff("packages/rove-ui/src/x.tsx", "+<span>\u{f419}</span>")).length, 1)
  assert.deepEqual(check(diff("packages/rove-web/src/x.ts", "+const WIDE = /[\\uf900-\\ufaff\\uff00-\\uffef]/")), [])
})

test("buttons follow docs/design/web-buttons.md; what is already there may stay but not grow", () => {
  const buttons = (before, after, added = [], file = "packages/rove-web/src/x.tsx") =>
    checkButtons([{ file, before, after, added: new Set(added) }]).length
  const icon = '<Button variant="icon" onClick={() => go(a > b)}>'
  assert.equal(buttons("", icon, [1]), 1)
  assert.equal(buttons("", icon, []), 0)
  assert.equal(
    buttons("", '<Button\n  variant="icon"\n  title={name}\n  aria-label={name}\n  onClick={() => go()}\n>', [2]),
    0,
  )
  assert.equal(buttons("", '<Button variant="icon" {...rest}>', [1]), 0)

  const red = '<Button tone="dangerQuiet">'
  assert.equal(buttons("", red), 1)
  assert.equal(buttons(red, red), 0)
  assert.equal(buttons(`${red}${red}`, red), 0)
  assert.equal(buttons("", `<DialogShell>${red}</DialogShell>`), 0)
  assert.equal(buttons("", `${red} {/* ui-ok: the only way out of a broken install */}`), 0)

  const solid = '<Button tone="primary">'
  assert.equal(buttons("", solid), 0)
  assert.equal(buttons("", `${solid}${solid}`), 1)
  assert.equal(buttons(`${solid}${solid}`, `${solid}<Button tone={busy ? "neutral" : "primary"}>`), 0)

  const row = 'import { PaneLine } from "../ui/shell/pane.tsx"\n'
  assert.equal(buttons(row, `${row}<Button size="sm">`), 1)
  assert.equal(buttons(row, `${row}<Button variant="link">`), 0)
  assert.equal(buttons("", '<Button size="sm">'), 0)
  assert.equal(buttons("", red, [], "packages/rove-web/src/ui/controls/x.tsx"), 0)
})
