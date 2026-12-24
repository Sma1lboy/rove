import { keptMap } from "../lib/kept/kept-map.ts"

const MAX_KEPT = 50

export const docEditing = keptMap("rove.web.docEditing", MAX_KEPT, (raw): raw is boolean => typeof raw === "boolean")
export const docScroll = keptMap("rove.web.docScroll", MAX_KEPT, (raw): raw is number => Number.isFinite(raw))
export const docMarkdown = keptMap("rove.web.docMarkdown", 1, (raw): raw is boolean => typeof raw === "boolean")
