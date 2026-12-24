import { keptMap } from "../lib/kept/kept-map.ts"
import { type Place, isPlace } from "../lib/kept/scroll-hold.ts"

const kept = keptMap<Place>("rove.web.filePlaces", 50, isPlace)

export const readArtifactPlace = (key: string): Place => kept.get(key) ?? {}
export const writeArtifactPlace = (key: string, place: Place): void => kept.set(key, place)
export const readArtifactScroll = (key: string): number => readArtifactPlace(key)[""]?.[0] ?? 0
export const writeArtifactScroll = (key: string, top: number): void => writeArtifactPlace(key, { "": [top, 0] })
export const clearArtifactScroll = (): void => kept.clear()
