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

export const DIFF_FILE =
  "sticky top-0 z-2 flex min-w-0 items-center bg-card font-mono text-meta/normal group-focus/preview:data-cursor:bg-primary-soft @max-md/preview:flex-wrap"
export const DIFF_FILE_FOLD =
  "flex min-h-8 min-w-0 cursor-pointer items-center gap-2 overflow-hidden px-2 text-left text-foreground touch:min-h-11 @max-md/preview:flex-1 @max-md/preview:basis-0"
export const DIFF_FILE_TOOL =
  "flex min-h-7 cursor-pointer items-center gap-1 px-2 font-sans text-meta whitespace-nowrap text-muted-foreground transition-colors duration-120 hover:text-foreground motion-reduce:transition-none touch:min-h-11 [&_svg]:flex-none"
export const DIFF_FILE_OTHERS =
  "grid min-w-0 motion-safe:animate-fold-in @max-md/preview:order-last @max-md/preview:-mt-1 @max-md/preview:basis-full touch:-mt-2"
export const DIFF_GAP = "min-h-6 items-center border-b-hairline border-dashed border-border touch:min-h-9"
