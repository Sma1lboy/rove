#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

const WEB = "packages/rove-web/src/"
const UI = `${WEB}ui/`
const SHEET = `${WEB}tailwind.css`
const RAW_CONTROL = /<button\b|<input\s[^>]*type="checkbox"/g
const RAW_FOLD = /<details\b/g
const SHEET_KEEP =
  /^\s*(:root|\*|html|body|#root|button|input|textarea|select|::?-webkit-scrollbar|\.xterm|\.term-host|@|&|from\b|to\b|\d+%)/
const BAD_TYPE_SCALE = /(?:^|[\s"'`:])text-(?:xs|sm|base|lg|xl|[2-9]xl)(?=$|[\s"'`/])/
const BANNED = [
  [/\[&:hover\]:/, "[&:hover]: sticks on touch; use hover:"],
  [/\btransition-all\b|transition:\s*all\b/, "transition-all animates layout; name the properties"],
  [/\boutline-none\b(?!.*focus-visible:)/, "outline-none with no focus-visible: replacement"],
  [/<IconChevron[A-Z]\w*\b/, 'raw IconChevron outside src/ui; use <Chevron> or <Mark is="fold|down|back" />'],
  [/<Icon[A-Z]\w*\b[^>]*\bsize=\{/, "numeric icon size={} outside src/ui; size via src/ui or Tailwind size-3.5/size-4"],
]
const OLD_COLOUR =
  /(?<![\w-])(?:text|border(?:-[trblxyse])?|outline|fill|stroke|decoration|caret)-(?:muted|accent)(?![\w-])/
const STUCK_HIDDEN = /\bopacity-0\b[^"'`]*animate-\[fade-in|animate-\[fade-in[^"'`]*\bopacity-0\b/
const ARBITRARY = /(?:^|[\s"'`:])-?[a-z][\w-]*-\[[^\]\s]+\]/
const TEXT_GLYPH = /^\s*[+×✕−✓✗◷⋯]\s*$|>[+×✕−✓✗◷⋯]<\/(?:button|Button|span)>/

export function check(diff, sheets = []) {
  const errors = sheets
    .filter((f) => f.startsWith(WEB) && f !== SHEET)
    .map((f) => `${f}: a stylesheet besides tailwind.css; style it with Tailwind in the TSX or a src/ui recipe`)
  let file = null
  let controls = 0
  let folds = 0
  for (const line of diff.split("\n")) {
    if (line.startsWith("--- ")) file = line.slice(4).replace(/^a\//, "")
    if (line.startsWith("+++ ") && line !== "+++ /dev/null") file = line.slice(4).replace(/^b\//, "")
    if (/^(\+\+\+|---) /.test(line) || !file?.startsWith(WEB) || !/^[+-]/.test(line)) continue
    const sign = line[0] === "+" ? 1 : -1
    const text = line.slice(1)
    if (sign > 0 && file === SHEET && /[{,]\s*$/.test(text) && !SHEET_KEEP.test(text))
      errors.push(`${file}: new rule (tokens, reset, scrollbars and xterm only): ${text.trim()}`)
    if (sign > 0 && /\.tsx?$/.test(file) && !text.includes("ui-ok:") && BAD_TYPE_SCALE.test(text))
      errors.push(`${file}: undefined Tailwind text-* size (use text-meta/body/title/display): ${text.trim()}`)
    if (sign > 0 && /\.tsx?$/.test(file) && !text.includes("ui-ok:") && OLD_COLOUR.test(text))
      errors.push(
        `${file}: -muted is now a fill and -accent the hover wash; the second text colour is -muted-foreground and the brand colour is -primary: ${text.trim()}`,
      )
    if (sign > 0 && file.endsWith(".tsx") && !text.includes("ui-ok:") && TEXT_GLYPH.test(text))
      errors.push(`${file}: typed symbol glyph in JSX; use Mark or a Tabler icon: ${text.trim()}`)
    if (sign > 0 && /\.tsx?$/.test(file) && STUCK_HIDDEN.test(text))
      errors.push(
        `${file}: opacity-0 with fade-in stays invisible (fade-in has no end frame); drop opacity-0 and fill "both": ${text.trim()}`,
      )
    if (!/\.tsx?$/.test(file) || file.startsWith(UI) || text.includes("ui-ok:")) continue
    controls += sign * (text.match(RAW_CONTROL)?.length ?? 0)
    folds += sign * (text.match(RAW_FOLD)?.length ?? 0)
    if (sign > 0 && ARBITRARY.test(text)) errors.push(`${file}: arbitrary value outside src/ui: ${text.trim()}`)
    if (sign > 0) for (const [re, why] of BANNED) if (re.test(text)) errors.push(`${file}: ${why}: ${text.trim()}`)
  }
  if (controls > 0)
    errors.push(
      `${controls} new raw <button>/checkbox outside src/ui: use src/ui/button.tsx (add a variant there if none fits)`,
    )
  if (folds > 0)
    errors.push(
      `${folds} new raw <details> outside src/ui: reuse an existing fold/row primitive or extract one into src/ui/ (see packages/rove-web/src/AGENTS.md)`,
    )
  return errors
}

if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const range = process.argv[2] ?? "origin/main...HEAD"
  const git = (args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 << 20 })
  const head = range.includes("..") ? range.split(/\.{2,3}/)[1] || "HEAD" : "HEAD"
  const sheets = git(["ls-tree", "-r", "--name-only", head, "--", WEB])
    .split("\n")
    .filter((f) => f.endsWith(".css"))
  const errors = check(git(["diff", "-U0", range, "--", WEB]), sheets)
  for (const e of errors) console.error(e)
  if (errors.length)
    console.error(
      "rove-web styles with Tailwind token classes in the TSX; a control used twice is a src/ui component (see packages/rove-web/src/AGENTS.md).",
    )
  process.exit(errors.length ? 1 : 0)
}
