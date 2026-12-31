export const SPACE_STAGE =
  "relative -mx-6 -mb-4 min-h-0 min-w-0 flex-1 overflow-hidden border-t-hairline border-border w-narrow:m-0 w-narrow:border-0"
export const SPACE_STAGE_INSET = "relative min-h-0 min-w-0 flex-1 overflow-hidden"
export const SPACE_FRAME =
  "absolute inset-0 size-full border-none [color-scheme:inherit] transition-opacity duration-150 motion-reduce:transition-none"
export const SPACE_RUN = "flex flex-none flex-col gap-2 pb-3 font-sans text-meta w-narrow:px-3 w-narrow:pt-2"
export const SPACE_RUN_ROW = "flex flex-wrap items-center gap-x-3 gap-y-1"
export const SPACE_RUN_WHAT =
  "max-h-40 overflow-y-auto overscroll-contain whitespace-pre-wrap rounded-item bg-secondary px-3 py-2 font-mono wrap-anywhere"
export const SPACE_LINE =
  "flex flex-none flex-wrap items-center gap-x-3 gap-y-1 pb-2 font-sans text-meta w-narrow:px-3 w-narrow:pt-2"
export const SPACE_UNSAVED =
  "pointer-events-none absolute inset-x-0 bottom-2 z-1 mx-auto my-0 w-fit max-w-[calc(100%-1rem)] rounded-control border-hairline border-border bg-popover px-3 py-1 font-sans text-meta text-warning shadow-popover animate-rise-in motion-reduce:animate-fade-in"
export const PIN_REST_PX = 352
export const PIN_GAP_PX = 6
export const PIN_DOCK = "relative flex flex-none flex-col mb-1.5 max-h-[calc(100%-22rem-6px)]"
export const PIN_BAR = "flex h-8 flex-none items-center gap-1 px-2 pb-1 font-sans text-meta"
export const PIN_NAME = "flex w-auto min-w-0 max-w-2/5 items-center gap-2 text-muted-foreground"
export const PIN_BOX = "h-[45dvh] min-h-0 flex-initial [anchor-name:--rove-pinned-space]"
export const PIN_SHUT = "h-0!"
export const PIN_SLIDE = "transition-[height] duration-180 ease-snap motion-reduce:transition-none"
export const PIN_LAYER =
  "absolute box-border overflow-hidden rounded-control border-hairline border-border [position-anchor:--rove-pinned-space] [top:anchor(top)] [left:anchor(left)] [width:anchor-size(width,640px)] [height:anchor-size(height,360px)]"
export const PIN_PAGE = "flex h-full min-h-40 flex-col bg-background"
export const SESSION_PICK = "-mx-1 flex h-108 min-h-0 flex-col w-narrow:-mx-3 w-narrow:h-[62dvh]"
export const SPACE_CHECK = "pointer-events-none fixed inset-0 -z-1 opacity-0"
export const GUEST_SPACE = "flex h-full min-h-0 flex-col font-sans"
export const GUEST_SPACE_HEAD =
  "flex flex-none items-center gap-2 border-b-hairline border-border px-4 py-2 pt-[max(--spacing(2),env(safe-area-inset-top))]"
export const GUEST_SPACE_DOT = "size-1.5 flex-none rounded-full"
export const GUEST_SPACE_BODY = "flex min-h-0 flex-1 flex-col px-4 pb-4 w-narrow:p-0"
export const SV_ROW = "flex min-h-12 items-center gap-3 py-1 font-sans text-meta touch:min-h-14"
export const SV_TITLE = "flex flex-wrap items-baseline gap-x-2 text-body text-foreground"
export const SV_SUB = "m-0 text-meta text-muted-foreground"
export const SV_ITEM = "flex flex-col not-first:border-t-hairline not-first:border-border"
export const SV_PICK =
  "border-hairline border-border mb-2 flex flex-col items-start gap-2 rounded-overlay bg-secondary px-4 py-3"
export const SV_PICK_ACTIONS = "flex flex-wrap items-center justify-end gap-2 self-stretch"
export const SV_SHARED = "flex flex-col items-start gap-2 border-t-hairline border-border pt-3"
