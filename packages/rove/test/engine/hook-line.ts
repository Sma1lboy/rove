export const hookLine = (line: string): string => `command -v ${line.split(" ")[0]} >/dev/null 2>&1 || exit 0; ${line}`
