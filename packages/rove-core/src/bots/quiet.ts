export const BOT_QUIET = "[quiet]"

export const saysQuiet = (text: string): boolean => text.trim() === BOT_QUIET

export const withoutQuietLine = (text: string): string => text.replace(/\s*\n\s*\[quiet\]\s*$/, "")
