const KIND_BG: Partial<Record<string, string>> = { add: "bg-diff-added-bg", del: "bg-diff-removed-bg" }
const KIND_INK: Partial<Record<string, string>> = { add: "text-diff-added", del: "text-diff-removed" }

export function diffRowClass(kind: string, o: { readonly cursor: boolean; readonly noted: boolean }): string {
  const bg = o.cursor
    ? "bg-secondary group-focus/preview:bg-primary-soft"
    : o.noted
      ? "bg-secondary"
      : (KIND_BG[kind] ?? "")
  const look =
    kind === "file"
      ? "mt-2 border-t-hairline border-border pt-1 font-semibold text-foreground"
      : kind === "hunk" || kind === "meta"
        ? "text-subtle-foreground"
        : ""
  const pointer = kind === "file" || kind === "note" ? "cursor-pointer" : "cursor-default"
  return `relative grid ${pointer} grid-cols-[max(4ch,var(--line-no,0ch))_max(4ch,var(--line-no,0ch))_2ch_minmax(0,1fr)] gap-x-2 gap-y-0 whitespace-pre px-3 group-data-file/preview:grid-cols-[max(4ch,var(--line-no,0ch))_1ch_minmax(0,1fr)] @max-md/preview:grid-cols-[max(3ch,var(--line-no,0ch))_max(3ch,var(--line-no,0ch))_1ch_minmax(0,1fr)] @max-md/preview:gap-x-1 @max-md/preview:px-2 @max-md/preview:group-data-file/preview:grid-cols-[max(3ch,var(--line-no,0ch))_1ch_minmax(0,1fr)] ${bg} ${look}`
}

export const DIFF_GUTTER = "text-right text-subtle-foreground"
export const OLD_GUTTER = `${DIFF_GUTTER} group-data-file/preview:hidden`

export const diffSignClass = (kind: string, noted: boolean, changed = false): string =>
  noted ? "text-primary" : changed ? "text-diff-added" : (KIND_INK[kind] ?? "")

export const diffCodeClass = (kind: string, colored = false): string =>
  `min-w-0 select-text whitespace-pre-wrap wrap-anywhere ${colored ? "text-foreground" : (KIND_INK[kind] ?? "")}`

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

export const DIFF_NOTE_TEXT = "min-w-0 select-text whitespace-pre-wrap wrap-anywhere text-primary"

export const DIFF_FILE_NAME = "col-span-3 flex min-w-0 items-baseline gap-2 overflow-hidden"
