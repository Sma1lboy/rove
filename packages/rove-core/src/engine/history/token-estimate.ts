const PIECES = /([A-Za-z]+)|(\d{1,3})|([\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af])|([^\w\s]+)|(\n+)|([^\W\da-zA-Z]|_)/g
const TO_ENGINE = 0.94

export function estimateTokens(text: string): number {
  let sum = 0
  for (const [piece, word, digits, wide, marks] of text.matchAll(PIECES)) {
    if (word) sum += 1 + Math.floor((word.length - 1) / 8)
    else if (digits) sum += 1
    else if (wide) sum += 0.75
    else if (marks) sum += 0.9 * Math.floor((marks.length + 2) / 3)
    else sum += piece ? 0.5 : 0
  }
  return Math.round(sum * TO_ENGINE)
}
