import { type NotePlace, follow, placeOf } from "../../docs/notes/doc-notes.ts"
import { sumOf } from "./pieces.ts"

const MOST_LINES = 12
const LINE_CHARS = 100
const HEAD_CHARS = 60

const brief = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => (line.length > LINE_CHARS ? `${line.slice(0, HEAD_CHARS)} ${line.length} ${sumOf(line)}` : line))
    .join("\n")

export function readingAt(text: string, { from, to }: { from: number; to: number }): NotePlace {
  return placeOf(brief(text), { from, to: Math.min(to, from + MOST_LINES - 1), text: "" })
}

export const lineRead = (place: NotePlace, text: string): number => follow(place, brief(text)).from
