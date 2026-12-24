export const MEDIA_CHAT = "my-1 flex w-96 max-w-full flex-col items-start gap-1"
export const MEDIA_PAGE = "flex min-h-0 flex-1 flex-col items-center justify-center p-3"
export const MEDIA_AUDIO = "block w-full max-w-120"
export const MEDIA_FRAME = "block aspect-video max-h-full w-full rounded-sm border-0"
export const MEDIA_FRAME_AUDIO = "block h-14 w-full max-w-120 border-0"
export const MEDIA_VIDEO = "block max-h-full min-h-0 max-w-full rounded-sm"
export const MEDIA_VIDEO_CHAT =
  "block aspect-video w-full rounded-sm border-hairline border-border bg-secondary object-contain"
const BOX =
  "flex w-full items-center justify-center gap-1.5 rounded-sm border-hairline border-border bg-secondary px-3 text-center font-sans text-meta text-muted-foreground"
export const MEDIA_BOX_CHAT = `${BOX} aspect-video flex-col`
export const MEDIA_BOX = `${BOX} aspect-video max-w-120 flex-col`
export const MEDIA_BOX_AUDIO = `${BOX} min-h-14 max-w-120 flex-wrap py-1.5`
export const MEDIA_BOX_PRESS =
  "border-dashed transition-transform duration-120 ease-out hover:border-border-strong hover:text-foreground active:scale-97 motion-reduce:transition-none motion-reduce:active:scale-none [&_svg]:flex-none"
