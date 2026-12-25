export const POPUP =
  "z-30 m-0 flex flex-col overflow-hidden rounded-overlay border-hairline border-border/60 bg-popover p-0 font-sans text-foreground shadow-popover origin-(--transform-origin) transition-[opacity,scale] duration-160 ease-arrive data-starting-style:scale-96 data-starting-style:opacity-0 data-ending-style:scale-97 data-ending-style:opacity-0 data-ending-style:duration-110 data-ending-style:ease-in motion-reduce:transition-none"
export const POPUP_ROW =
  "flex min-h-8 w-full flex-none cursor-pointer items-center gap-2 rounded-item px-2.5 py-1.5 text-left font-sans text-body leading-[1.4] font-medium text-foreground transition-colors duration-120 ease-out select-none data-highlighted:bg-accent data-disabled:cursor-default data-disabled:opacity-50 motion-reduce:transition-none touch:min-h-10 w-narrow:min-h-11"
export const POPUP_HEADING =
  "px-2.5 pt-2 pb-1 font-sans text-meta leading-[1.4] font-medium text-muted-foreground select-none"
export const POPUP_RULE = "mx-2.5 my-1 h-(--hairline) flex-none bg-border"
export const POPUP_EMPTY = "m-0 px-2.5 py-5 empty:hidden text-center font-sans text-meta text-muted-foreground"
export const MATCH =
  "[&_mark]:bg-transparent [&_mark]:font-semibold [&_mark]:text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))]"
export const TAG =
  "inline-flex h-5.5 max-w-full min-w-0 flex-none items-center gap-0.5 rounded-control bg-raised pr-0.5 pl-2.5 font-sans text-meta font-medium text-foreground shadow-knob animate-fade-in motion-reduce:animate-none data-disabled:pr-2.5 touch:h-8 touch:pl-3"
export const TAG_REMOVE =
  "grid size-4.5 flex-none cursor-pointer place-items-center rounded-control text-subtle-foreground transition-[color,background-color] duration-120 ease-out hover:bg-control hover:text-foreground data-disabled:hidden motion-reduce:transition-none touch:size-7"
export const TAGS_FRAME =
  "flex w-full min-w-0 cursor-text flex-wrap items-center gap-1 rounded-[min(var(--radius-control),var(--radius-overlay))] p-1 touch:p-1.5"
export const TAGS_INPUT =
  "h-5.5 min-w-16 flex-1 border-0 bg-transparent p-0 pl-2.5 font-sans text-meta text-foreground outline-none placeholder:text-subtle-foreground touch:h-8"
