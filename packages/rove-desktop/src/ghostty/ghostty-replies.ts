// biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw terminal replies is the point
const HOST_ANSWERED = /\x1b\[\?[0-9;]*c|\x1b\[\??[0-9;]*\$y|\x1b\](?:10|11);[^\x07\x1b]*(?:\x07|\x1b\\)/g

export function withoutHostAnswered(data: string): string {
  return data.replace(HOST_ANSWERED, "")
}
