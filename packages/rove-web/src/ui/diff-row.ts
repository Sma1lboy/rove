const KIND_BG: Partial<Record<string, string>> = { add: "bg-diff-added-bg", del: "bg-diff-removed-bg" }
const KIND_INK: Partial<Record<string, string>> = { add: "text-diff-added", del: "text-diff-removed" }

export function diffRowClass(kind: string, o: { readonly cursor: boolean; readonly noted: boolean }): string {
  const bg = o.cursor ? "bg-inset group-focus/preview:bg-accent-soft" : o.noted ? "bg-inset" : (KIND_BG[kind] ?? "")
  const look =
    kind === "file"
      ? "mt-2 border-t-hairline border-line pt-1 font-bold text-ink"
      : kind === "hunk" || kind === "meta"
        ? "text-subtle"
        : ""
  const pointer = kind === "file" || kind === "note" ? "cursor-pointer" : "cursor-default"
  return `relative grid ${pointer} grid-cols-[4ch_4ch_2ch_minmax(0,1fr)] gap-x-2 gap-y-0 whitespace-pre px-3 group-data-file/preview:grid-cols-[4ch_1ch_minmax(0,1fr)] @max-md/preview:grid-cols-[3ch_3ch_1ch_minmax(0,1fr)] @max-md/preview:gap-x-1 @max-md/preview:px-1.5 @max-md/preview:group-data-file/preview:grid-cols-[3ch_1ch_minmax(0,1fr)] ${bg} ${look}`
}

export const DIFF_GUTTER = "text-right text-subtle"
export const OLD_GUTTER = `${DIFF_GUTTER} group-data-file/preview:hidden`

export const diffSignClass = (kind: string, noted: boolean, changed = false): string =>
  noted ? "text-accent" : changed ? "text-diff-added" : (KIND_INK[kind] ?? "")

export const diffCodeClass = (kind: string, colored = false): string =>
  `min-w-0 select-text whitespace-pre-wrap wrap-anywhere ${colored ? "text-ink" : (KIND_INK[kind] ?? "")}`

export const SYNTAX_INK: Readonly<Record<string, string>> = {
  comment: "text-syntax-comment",
  string: "text-syntax-string",
  keyword: "text-syntax-keyword",
  number: "text-syntax-number",
  function: "text-syntax-function",
  type: "text-syntax-type",
  operator: "text-syntax-operator",
}

export const WORD_BG: Partial<Record<string, string>> = {
  add: "rounded-xs bg-diff-added/30",
  del: "rounded-xs bg-diff-removed/30",
}

export const DIFF_NOTE_TEXT = "min-w-0 select-text whitespace-pre-wrap wrap-anywhere text-accent"

export const DIFF_FILE_NAME = "col-span-3 flex min-w-0 items-baseline gap-2 overflow-hidden"
