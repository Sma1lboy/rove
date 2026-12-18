export const BOT_QUIET = "[quiet]"

export const saysQuiet = (text: string): boolean => /(^|\n)\s*\[quiet\]$/.test(text.trim())
