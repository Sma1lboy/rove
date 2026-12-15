export const CONNECTORS_COLUMN = "@container mx-auto flex w-full max-w-5xl flex-col"
export const CONNECTORS_HINT = "m-0 -mt-1.5 pb-3 text-meta text-muted-foreground"
export const CONNECTORS_TABS = "mb-1"
export const CONNECTOR_SECTION = "scroll-mt-4"
export const connectorStackClass = (cards: boolean): string => `flex flex-col pb-4 ${cards ? "gap-2.5 pt-3" : "gap-4"}`
