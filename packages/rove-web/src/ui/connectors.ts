export const CONNECTORS_COLUMN = "mx-auto flex w-full max-w-3xl flex-col"
export const CONNECTORS_HINT = "m-0 pb-4 text-meta text-muted"
export const CONNECTOR_TILES = "grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2 pb-6"
export const CONNECTOR_TILE = "gap-1 border-line bg-surface px-3 py-2.5 hover:border-line-active"
export const CONNECTOR_TILE_HEAD = "flex min-w-0 items-center gap-2 text-body text-ink"
export const CONNECTOR_TILE_ICON = "size-4 flex-none text-muted"
export const connectorTileState = (on: boolean): string => `truncate text-meta ${on ? "text-success" : "text-subtle"}`
export const CONNECTOR_SECTION = "scroll-mt-4 pb-6"
