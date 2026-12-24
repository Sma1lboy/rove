import { keptMap } from "../lib/kept/kept-map.ts"
import { type Place, isPlace } from "../lib/kept/scroll-hold.ts"

export const places = keptMap<Place>("rove.web.framePlaces", 200, isPlace)

export const tabPrefix = (taskId: string, tabId: string): string => `${taskId}\0${tabId}\0`

export const dropTabPlaces = (taskId: string, tabId: string): void => places.drop(tabPrefix(taskId, tabId))
