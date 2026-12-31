import type { ScreenMenu, ScreenMenuOption, ScreenMenuTab, ScreenRow } from "@sma1lboy/rove-core/types/screen-chat.ts"

export const RULE = /^─{10,}/
const MENU_LOOK_UP = 40
const MENU_EDGE = /^[─▔]{10,}/
const NUMBERED = /^\s*❯?\s*(\d+\. (?:\[[ ✔✓x]\] )?)/
const DASHES = /^╌{10,}/
const CHECKBOX = /^\[([ ✔✓x])\] /
const OWN_MENU_ROW = /^(?:Tip: |←)/
const OWN_WORDS_ROW = "Type something else"
const TAB = /([☐☒✔]) (.+?)(?=\s+[☐☒✔] |\s*→?\s*$)/g

export const textOf = (row: ScreenRow): string =>
  row
    .map((run) => run.text)
    .join("")
    .replaceAll("\u00a0", " ")

const CUBE = [0, 95, 135, 175, 215, 255] as const

function indexedRgb(index: number): readonly [number, number, number] | null {
  if (index < 16) return null
  if (index >= 232) return [8 + (index - 232) * 10, 8 + (index - 232) * 10, 8 + (index - 232) * 10]
  const at = index - 16
  const level = (step: number): number => CUBE[step % 6] as number
  return [level(Math.floor(at / 36)), level(Math.floor(at / 6)), level(at)]
}

export function rgb(color: string | undefined): readonly [number, number, number] | null {
  if (color?.startsWith("p")) return indexedRgb(Number(color.slice(1)))
  if (!color?.startsWith("#")) return null
  const n = Number.parseInt(color.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function hued(color: string | undefined): boolean {
  if (!color) return false
  const v = rgb(color)
  if (!v) return !["p0", "p7", "p8", "p15"].includes(color)
  return Math.max(...v) - Math.min(...v) >= 24
}

export function grey(run: { fg?: string; dim?: true }): boolean {
  if (run.dim || run.fg === "p7" || run.fg === "p8") return true
  const v = rgb(run.fg)
  if (!v || hued(run.fg)) return false
  const light = (v[0] + v[1] + v[2]) / 3
  return light > 70 && light < 200
}

export const inked = (row: ScreenRow) => row.filter((run) => run.text.trim() !== "")
export const allGrey = (row: ScreenRow): boolean => inked(row).length > 0 && inked(row).every(grey)

function optionWords(row: ScreenRow, from: number): { label: string; aside: string } {
  const text = textOf(row)
  let cut = text.length
  let end = text.length
  for (const run of [...row].reverse()) {
    if (run.text.trim() !== "" && !grey(run)) break
    end -= run.text.length
    if (/^\s*·(?:\s|$)/.test(run.text)) cut = end
  }
  return {
    label: text
      .slice(from, cut)
      .trim()
      .replace(/^\d+\.\s+/, ""),
    aside: text
      .slice(cut)
      .replace(/^\s*·\s*/, "")
      .trim(),
  }
}

function tabsOf(row: ScreenRow): ScreenMenuTab[] {
  const text = textOf(row)
  let from = 0
  let lit = -1
  for (const run of row) {
    if (hued(run.bg)) lit = from + run.text.search(/\S/)
    from += run.text.length
  }
  const found = [...text.matchAll(TAB)]
  const current = found.findIndex((tab) => tab.index === lit)
  return found.map((tab, i) => ({
    label: (tab[2] as string).trim(),
    keys: (i > current ? "\x1b[C" : "\x1b[D").repeat(current === -1 ? 0 : Math.abs(i - current)),
    ...(i === current && { current: true as const }),
    ...(tab[1] === "☒" && { done: true as const }),
  }))
}

function askBar(rows: readonly ScreenRow[]): { rows: number; tabs: Omit<ScreenMenuTab, "keys">[] } | null {
  const lead = inked(rows[0] ?? [])[0]
  if (!lead?.bold || lead.text.trim() !== "Ask") return null
  const blank = rows.findIndex((row) => inked(row).length === 0)
  const bar = blank === -1 ? rows.slice(0, 1) : rows.slice(0, blank)
  const tabs = bar.flatMap((row) => {
    const text = textOf(row)
    const bold = row.map((run) => (run.bold ? "b" : " ").repeat(run.text.length)).join("")
    return [...text.matchAll(/\S+(?: \S+)*/g)].flatMap(({ 0: said, index }) =>
      /^Ask(?: ·|$)/.test(said)
        ? []
        : [
            {
              label: said.replace(/ ✔$/, ""),
              ...(bold[index] === "b" && { current: true as const }),
              ...(said.endsWith(" ✔") && { done: true as const }),
            },
          ],
    )
  })
  return { rows: bar.length, tabs }
}

export const ownWordsAt = (options: ScreenMenu["options"]): number =>
  options.length - (options[0]?.checked === undefined ? 1 : 2)

function asksQuestion(options: ScreenMenu["options"], review: boolean): boolean {
  if (review) return options[0]?.label === "Submit answers"
  const own = options[ownWordsAt(options)]
  return own !== undefined && (own.label === OWN_WORDS_ROW || own.checked === true)
}

export function menuOf(rows: readonly ScreenRow[]): { start: number; menu: ScreenMenu } | null {
  const line = (i: number): string => textOf(rows[i] as ScreenRow).trimEnd()
  const isCursor = (row: ScreenRow): boolean => {
    const first = inked(row)[0]
    return first?.text.trim() === "❯" && hued(first.fg) && row[0]?.bg === undefined
  }
  const anchor = rows.map(isCursor).lastIndexOf(true)
  if (anchor === -1) return null
  const numbered = rows.findIndex(
    (_, i) => i !== anchor && /^\s*\d+\. /.test(line(i)) && Math.abs(i - anchor) < MENU_LOOK_UP,
  )
  const sample = /^\s*❯?\s*\d+\. /.test(line(anchor)) || numbered === -1 ? anchor : numbered
  const labelCol = line(sample).search(/[^\s❯✔]/)
  const lead = (text: string): string => text.slice(0, labelCol).replace(/[❯✔]/g, " ")
  const within = (text: string): boolean => text.trim() !== "" && (RULE.test(text.trim()) || lead(text).trim() === "")
  let top = anchor
  while (top > 0 && within(line(top - 1))) top--
  while (top < anchor && (line(top).search(/[^\s❯✔]/) !== labelCol || RULE.test(line(top).trim()))) top++
  const options: { -readonly [K in keyof ScreenMenuOption]: ScreenMenuOption[K] }[] = []
  let current = 0
  const described = (i: number): boolean =>
    i >= 0 &&
    i + 1 < rows.length &&
    line(i).search(/[^\s❯]/) === labelCol &&
    !allGrey(rows[i] as ScreenRow) &&
    line(i + 1).search(/\S/) === labelCol &&
    allGrey(rows[i + 1] as ScreenRow) &&
    (i + 2 >= rows.length || line(i + 2).trim() === "")
  const listed = NUMBERED.test(line(sample))
  const spaced = sample === anchor && !listed && described(anchor)
  if (spaced) {
    while (described(top - 3)) top -= 3
    for (let i = top; described(i); i += 3) {
      if (i === anchor) current = options.length
      options.push({ label: line(i).slice(labelCol).trim(), detail: line(i + 1).trim(), keys: "" })
    }
  }
  let labelEnd = -1
  for (let i = top; !spaced && i < rows.length && within(line(i)); i++) {
    const text = line(i)
    if (RULE.test(text.trim())) continue
    const row = rows[i] as ScreenRow
    const at = text.search(/[^\s❯]/)
    const last = options.at(-1)
    const number = text.match(NUMBERED)
    const wrapped = listed && !number && !isCursor(row) && (at === labelEnd || last?.checked === undefined)
    if (at > labelCol && last && (allGrey(row) || (wrapped && last.detail !== undefined))) {
      last.detail = `${last.detail ? `${last.detail} ` : ""}${text.trim()}`
      continue
    }
    if (at > labelCol && last && wrapped) {
      last.label = `${last.label} ${text.trim()}`
      continue
    }
    labelEnd = number ? number[0].length : -1
    if (isCursor(row)) current = options.length
    const { label, aside } = optionWords(row, at)
    const box = label.match(CHECKBOX)
    options.push({
      label: box ? label.slice(box[0].length) : label,
      keys: "",
      ...(aside ? { detail: aside } : {}),
      ...(box ? { checked: box[1] !== " " } : {}),
    })
  }
  if (options.length < 2) return null
  for (const [i, option] of options.entries()) {
    option.keys = `${(i > current ? "\x1b[B" : "\x1b[A").repeat(Math.abs(i - current))}\r`
    if (i === current) option.current = true
  }
  let start = top
  for (let i = top - 1; i >= 0 && i >= top - MENU_LOOK_UP; i--) {
    if (MENU_EDGE.test(line(i).trim())) {
      start = i
      break
    }
  }
  const first = rows.findIndex((row, i) => i > start && inked(row).length > 0)
  const ask = start < top && first < top ? askBar(rows.slice(first, top)) : null
  const above = (start === top ? [top - 1, top - 2] : Array.from({ length: top - start - 1 }, (_, k) => start + 1 + k))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)
    .filter((i) => {
      const text = line(i).trim()
      return (
        text !== "" &&
        !(ask && i < first + ask.rows) &&
        !DASHES.test(text) &&
        !OWN_MENU_ROW.test(text) &&
        !(rows[i] as ScreenRow).some((run) => hued(run.bg))
      )
    })
  const at = ask?.tabs.findIndex((tab) => tab.current) ?? -1
  if (ask) {
    const said = above.map((i) => line(i).trim().replace(/^│ ?/, ""))
    const review = at !== -1 && at === ask.tabs.length - 1
    const tabs = ask.tabs.map((tab, i) => ({
      ...tab,
      keys:
        i === at || at === -1 ? "" : "\x1b[A".repeat(current) + (i > at ? "\x1b[C" : "\x1b[D").repeat(Math.abs(i - at)),
    }))
    const plain = rows.slice(start, top).every((row) => !DASHES.test(textOf(row).trim()))
    const question = plain && !(rows[start] as ScreenRow).some((run) => hued(run.fg)) && asksQuestion(options, review)
    return {
      start,
      menu: {
        ...(question && { question }),
        title: review ? (ask.tabs[at]?.label ?? "") : said.join(" "),
        ...(tabs.length > 1 && { tabs }),
        body: review ? said : [],
        options,
      },
    }
  }
  const titleRow = above.find((i) => inked(rows[i] as ScreenRow).every((run) => run.bold)) ?? above.at(-1)
  if (start === top && titleRow !== undefined) start = Math.min(...above)
  const bar = rows.slice(start, top).find((row) => textOf(row).trimStart().startsWith("←"))
  const tabs = bar ? tabsOf(bar) : []
  return {
    start,
    menu: {
      title: titleRow === undefined ? "" : line(titleRow).trim(),
      ...(tabs.length > 1 && { tabs }),
      body: above.filter((i) => i !== titleRow).map((i) => line(i).trim()),
      options,
    },
  }
}
