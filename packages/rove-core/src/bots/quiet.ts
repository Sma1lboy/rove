export const BOT_QUIET = "[quiet]"

export const saysQuiet = (text: string): boolean => text.trim() === BOT_QUIET

export const withoutQuietLine = (text: string): string => text.replace(/\s*\n\s*\[quiet\]\s*$/, "")

const SKIP_NOTES = /^(?:\s*\[ROVE GATE g-\d+ skipped\][\s\S]*?\nThe owner skipped this question[^\n]*\s*)+/

export const withoutSkipNotes = (text: string): string => text.replace(SKIP_NOTES, "")
