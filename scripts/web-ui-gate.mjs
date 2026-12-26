#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

const WEB = "packages/rove-web/src/"
const UI = `${WEB}ui/`
const KIT = "packages/rove-ui/src/"
const TABLER_HOME = new Set([`${KIT}icon.tsx`, `${KIT}glyph.tsx`, `${KIT}chevron.tsx`])
const TABLER_IMPORT = /import\s+(?:type\s+)?(\{[^}]*\}|\*\s+as\s+\w+)\s+from\s+["']@tabler\/icons-react["']/g
const ICON_TAG = /<Icon\b([^>]*?)\/?>/gs
const ICON_SIZED = /\bstroke(?:Width)?=|\bclassName=[^>]*(?<![\w-])(?:size|[hw])-[\d[]/
const NERD_PUA = /[\u{E000}-\u{F8FF}]|\\u\{?(?:[eE][\da-fA-F]{3}|[fF][0-8][\da-fA-F]{2})\b/u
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
  [/<select\b/, "native <select> outside src/ui; use Select (packages/rove-ui/src/select.tsx)"],
  [/\brole="radio(?:group)?"/, "hand-made choice outside src/ui; use Segmented, ChipRow or Choice"],
  [/<p\b[^>]*\btext-(?:error|destructive)\b/, "hand-coloured error paragraph; use ErrorLine"],
  [/<Icon[A-Z]\w*\b[^>]*\bsize=\{/, "numeric icon size={} outside src/ui; size via src/ui or Tailwind size-3.5/size-4"],
]
const OLD_COLOUR =
  /(?<![\w-])(?:text|border(?:-[trblxyse])?|outline|fill|stroke|decoration|caret)-(?:muted|accent)(?![\w-])/
const STUCK_HIDDEN = /\bopacity-0\b[^"'`]*animate-\[fade-in|animate-\[fade-in[^"'`]*\bopacity-0\b/
const BARE_PLACE_IN_HAS = /\bhas(?:-\[|\()(?:[^\s"'`\]]*[>_+~(,\s])?:(?:nth|first|last|only)-/
const ARBITRARY = /(?:^|[\s"'`:])-?[a-z][\w-]*-\[[^\]\s]+\]/
const TEXT_GLYPH = /^\s*[+×✕−✓✗◷⋯]\s*$|>[+×✕−✓✗◷⋯]<\/(?:button|Button|span)>/

export function tablerNames(src) {
  return new Set(
    [...(src ?? "").matchAll(TABLER_IMPORT)].flatMap(([, list]) =>
      list.startsWith("*")
        ? ["*"]
        : list
            .slice(1, -1)
            .split(",")
            .map(
              (n) =>
                n
                  .trim()
                  .replace(/^type\s+/, "")
                  .split(/\s+as\s+/)[0],
            )
            .filter(Boolean),
    ),
  )
}

export function checkIcons(files) {
  const errors = []
  for (const { file, before, after, added } of files) {
    if (!/\.tsx?$/.test(file) || !(file.startsWith(WEB) || file.startsWith(KIT))) continue
    if (!TABLER_HOME.has(file)) {
      const had = tablerNames(before)
      const fresh = [...tablerNames(after)].filter((n) => !had.has(n))
      if (fresh.length)
        errors.push(
          `${file}: imports ${fresh.join(", ")} from @tabler/icons-react; register the icon in ${KIT}icon.tsx and draw it with <Icon name size>`,
        )
    }
    for (const m of (after ?? "").matchAll(ICON_TAG)) {
      const first = after.slice(0, m.index).split("\n").length
      const last = first + m[0].split("\n").length - 1
      let touched = false
      for (let l = first; l <= last && !touched; l++) touched = added.has(l)
      if (touched && ICON_SIZED.test(m[1]))
        errors.push(`${file}:${first}: <Icon> takes size="xs|sm|md|lg|xl" only; no size, h-, w- or stroke classes`)
    }
  }
  return errors
}

const BUTTON_RULES = "docs/design/web-buttons.md"
const DANGER_TONE = /\btone=(?:"danger(?:Quiet)?"|\{[^}]*"danger(?:Quiet)?")/
const PRIMARY_TONE = /\btone=(?:"primary"|\{[^}]*"primary")/
const ROW_HOME = /ui\/shell\/pane\.tsx["']|\bpgRowClass\b/

export function buttonTags(src) {
  const tags = []
  for (const m of (src ?? "").matchAll(/<Button\b/g)) {
    let depth = 0
    let end = m.index + m[0].length
    for (; end < src.length; end++) {
      const c = src[end]
      if (c === "{") depth++
      else if (c === "}") depth--
      else if (c === ">" && depth === 0) break
    }
    const first = src.slice(0, m.index).split("\n").length
    const props = src.slice(m.index, end)
    const rest = src.slice(end, src.indexOf("\n", end) < 0 ? src.length : src.indexOf("\n", end))
    if (!`${props}${rest}`.includes("ui-ok:")) tags.push({ first, last: first + props.split("\n").length - 1, props })
  }
  return tags
}

export function checkButtons(files) {
  const errors = []
  for (const { file, before, after, added } of files) {
    if (!file.endsWith(".tsx") || !file.startsWith(WEB) || file.startsWith(UI)) continue
    if (/^(?:gallery|demo|wall)\//.test(file.slice(WEB.length))) continue
    const now = buttonTags(after)
    const was = buttonTags(before)
    for (const { first, last, props } of now) {
      let touched = false
      for (let l = first; l <= last && !touched; l++) touched = added.has(l)
      if (!touched || !/\bvariant="icon"/.test(props) || /\{\.\.\./.test(props)) continue
      if (!/\baria-label=/.test(props) || !/\btitle=/.test(props))
        errors.push(`${file}:${first}: an icon button needs both aria-label and title (${BUTTON_RULES})`)
    }
    const count = (tags, hit) => tags.filter(({ props }) => hit(props)).length
    const grew = (hit, floor = 0) => count(now, hit) > Math.max(count(was, hit), floor)
    const dialog = /\bDialogShell\b/.test(after ?? "")
    if (!dialog && grew((p) => DANGER_TONE.test(p)))
      errors.push(
        `${file}: a new red button outside a dialog; put it last behind "⋯" or use variant="linkDanger", and ask with ConfirmInline (${BUTTON_RULES})`,
      )
    if (!dialog && grew((p) => PRIMARY_TONE.test(p), 1))
      errors.push(`${file}: a second solid primary button; a screen has one main action (${BUTTON_RULES})`)
    if (ROW_HOME.test(after ?? "") && grew((p) => !/\bvariant=/.test(p)))
      errors.push(
        `${file}: a new boxed button in a panel or list row; use an icon button, variant="link" or a "⋯" menu (${BUTTON_RULES})`,
      )
  }
  return errors
}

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
    if (/^(\+\+\+|---) /.test(line) || !/^[+-]/.test(line)) continue
    const sign = line[0] === "+" ? 1 : -1
    const text = line.slice(1)
    if (sign > 0 && (file?.startsWith(WEB) || file?.startsWith(KIT)) && /\.tsx?$/.test(file) && NERD_PUA.test(text))
      errors.push(
        `${file}: Nerd Font character; draw it with <Icon name> so it does not depend on the font: ${text.trim()}`,
      )
    if (!file?.startsWith(WEB)) continue
    if (sign > 0 && file === SHEET && /[{,]\s*$/.test(text) && !SHEET_KEEP.test(text))
      errors.push(`${file}: new rule (tokens, reset, scrollbars and xterm only): ${text.trim()}`)
    if (sign > 0 && text.includes("light-dark("))
      errors.push(
        `${file}: the build rewrites light-dark() so that it stays dark in the light theme; give the light value under :root[data-scheme="light"]: ${text.trim()}`,
      )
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
    if (sign > 0 && /\.(?:tsx?|css)$/.test(file) && BARE_PLACE_IN_HAS.test(text))
      errors.push(
        `${file}: :has() with a position and no tag name makes Safari re-check the whole page on every inserted element; name the tag or a data attribute: ${text.trim()}`,
      )
    if (!/\.tsx?$/.test(file) || file.startsWith(UI) || text.includes("ui-ok:")) continue
    controls += sign * (text.match(RAW_CONTROL)?.length ?? 0)
    folds += sign * (text.match(RAW_FOLD)?.length ?? 0)
    if (sign > 0 && ARBITRARY.test(text)) errors.push(`${file}: arbitrary value outside src/ui: ${text.trim()}`)
    if (sign > 0) for (const [re, why] of BANNED) if (re.test(text)) errors.push(`${file}: ${why}: ${text.trim()}`)
  }
  if (controls > 0)
    errors.push(
      `${controls} new raw <button>/checkbox outside src/ui: use packages/rove-ui/src/button.tsx (add a variant there if none fits)`,
    )
  if (folds > 0)
    errors.push(
      `${folds} new raw <details> outside src/ui: reuse an existing fold/row primitive or extract one into src/ui/ (see packages/rove-web/src/AGENTS.md)`,
    )
  return errors
}

function addedLines(diff) {
  const added = new Map()
  let file = null
  let at = 0
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) file = line === "+++ /dev/null" ? null : line.slice(4).replace(/^b\//, "")
    const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)/)
    if (hunk) at = Number(hunk[1])
    else if (file && line.startsWith("+") && !line.startsWith("+++ ")) {
      if (!added.has(file)) added.set(file, new Set())
      added.get(file).add(at++)
    }
  }
  return added
}

export function gate(range = "origin/main...HEAD") {
  const git = (args, stderr = "inherit") =>
    execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", stderr] })
  const [from, to] = range.split(/\.{2,3}/)
  const head = to || "HEAD"
  const base = range.includes("...") ? git(["merge-base", from, head]).trim() : from
  const show = (rev, f) => {
    try {
      return git(["show", `${rev}:${f}`], "ignore")
    } catch {
      return ""
    }
  }
  const sheets = git(["ls-tree", "-r", "--name-only", head, "--", WEB])
    .split("\n")
    .filter((f) => f.endsWith(".css"))
  const diff = git(["diff", "-U0", range, "--", WEB, KIT])
  const files = [...addedLines(diff)].map(([file, added]) => ({
    file,
    added,
    before: show(base, file),
    after: show(head, file),
  }))
  return [...check(diff, sheets), ...checkIcons(files), ...checkButtons(files)]
}

if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = gate(process.argv[2])
  for (const e of errors) console.error(e)
  if (errors.length)
    console.error(
      "rove-web styles with Tailwind token classes in the TSX; a control used twice is a src/ui component (see packages/rove-web/src/AGENTS.md).",
    )
  process.exit(errors.length ? 1 : 0)
}
