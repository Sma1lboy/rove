export const BOT_QUIET = "[quiet]"

// "done\n\n[quiet]" is quiet; "[quiet] but the build is red" says something.
export const saysQuiet = (text: string): boolean => /(^|\n)\s*\[quiet\]$/.test(text.trim())
