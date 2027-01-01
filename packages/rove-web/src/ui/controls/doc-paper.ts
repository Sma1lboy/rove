export const DOC_PAPER =
  "@container/doc relative flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground normal-nums [--paper:var(--doc-paper)] [--ink:var(--doc-ink)] [--inset:var(--doc-inset)] [--muted:var(--doc-quiet)] [--subtle:var(--doc-quiet)] [--line:var(--doc-rule)]"

export const DOC_TOP =
  "pointer-events-none absolute inset-x-0 top-0 z-3 flex items-start gap-[5.5px] bg-[linear-gradient(var(--doc-scrim),transparent)] p-[6.5px] pb-[9px] touch:pb-2 *:pointer-events-auto"
export const DOC_TOP_REST = "pointer-events-none! ml-auto"

const FILL = "border-hairline border-(--doc-edge) bg-(--doc-control)"
export const DOC_GROUP = `flex h-[33px] flex-none items-center rounded-full ${FILL} touch:h-11`
export const DOC_GROUP_NAME = `${DOC_GROUP} min-w-0 shrink! [&>button]:min-w-0 [&>button]:shrink! [&_span]:truncate`
export const DOC_FLOAT = "rounded-lg bg-(--doc-control) text-foreground"

const PRESS =
  "transition-[background-color,scale] duration-120 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-none"
const TOOL = `inline-flex h-full flex-none cursor-pointer items-center justify-center rounded-full font-sans text-meta text-foreground enabled:hover:bg-accent aria-pressed:bg-accent data-menu-open:bg-accent aria-current:text-primary disabled:cursor-default disabled:opacity-40 focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-ring ${PRESS} [&_svg]:[stroke-width:1.25] touch:relative touch:after:absolute touch:after:inset-x-(--reach,0px) touch:after:-inset-y-[1.5px] touch:after:content-['']`
export const DOC_TOOL = `${TOOL} w-[31px] touch:w-11 [&_svg]:size-[17px]!`
export const DOC_ROUND = `${TOOL} w-8 [--reach:-1.5px] touch:w-10.5 [&_svg]:size-[15px]! [&_.tabler-icon-aspect-ratio]:size-[21px]!`
export const DOC_WORDS = `${TOOL} gap-[7px] px-[11.5px] [--reach:-2px] [&_svg]:size-[17px]! narrow:[&_svg+span]:hidden`
export const DOC_MODE = `${TOOL} w-[51px] gap-[5.75px] pl-[5.25px] [&_svg]:size-[17px]! [&_svg:last-child]:size-[12px]! [&_svg:last-child]:[stroke-width:1]`
export const DOC_STATE =
  "flex min-w-0 items-center px-3 text-meta [&_output]:p-0 [&_output]:text-foreground [&_output[data-tone=error]]:text-destructive"

export const DOC_BUBBLE = `z-4 flex h-[32.5px] items-center px-0.5 ${DOC_FLOAT} in-data-wait:invisible motion-safe:animate-pop-in`
export const DOC_BUBBLE_TOOL = `${TOOL} h-[28px]! w-[28.75px] rounded-md! [&_svg]:size-[14px]! [&_svg]:[stroke-width:1.2] [&_.tabler-icon-bold]:size-[20px]! [&_.tabler-icon-bold]:[stroke-width:2.1] [&_.tabler-icon-code]:size-[12px]! [&_.tabler-icon-italic]:size-[17px]! [&_.tabler-icon-strikethrough]:size-[17px]!`
export const DOC_BUBBLE_WORDS = `${TOOL} h-[28px]! gap-1 rounded-md! px-[7px] [&_svg]:size-[14px]! [&_svg]:[stroke-width:1.05] [&_svg:last-child:not(:first-child)]:size-[14px]!`
export const DOC_BUBBLE_RULE = "mx-1 h-[17.5px] w-px flex-none bg-(--doc-rule)"

export const DOC_GRIP =
  "absolute top-0 left-0 z-2 grid [&[hidden]]:hidden h-[22px] w-[19px] cursor-grab touch-none place-items-center rounded-xs text-(--doc-grip) hover:bg-accent active:cursor-grabbing data-menu-open:bg-accent focus-visible:outline-1 focus-visible:outline-ring"
export const DOC_GRIP_DOTS =
  "h-[12.9px] w-[9.5px] [background:radial-gradient(circle_at_center,currentColor_1.05px,transparent_1.3px)_0_0/4.75px_4.3px]"
export const DOC_DROP =
  "pointer-events-none absolute top-0 left-0 z-2 [&[hidden]]:hidden h-0.5 rounded-full bg-primary transition-[translate,width] duration-80 ease-out motion-reduce:transition-none"
export const DOC_LIFTED = "pointer-events-none absolute top-0 left-0 z-1 rounded-sm bg-foreground/8 [&[hidden]]:hidden"
export const DOC_ROOMY = "hidden h-full @min-[440px]/doc:contents narrow:contents"
export const DOC_FITS = "hidden h-full @min-[300px]/doc:contents narrow:contents"
export const DOC_BELOW = "relative flex min-h-0 min-w-0 flex-1 flex-col pt-[46px] touch:pt-15"
export const DOC_ALERT =
  "flex-none px-2 py-1.5 [&_output]:block [&_output]:p-0 [&_output]:text-foreground [&_output]:whitespace-normal [&_output[data-tone=error]]:text-destructive"
