export const mixedLineEndings = (text: string): boolean =>
  /\r(?!\n)/.test(text) || (text.includes("\r\n") && /(?:^|[^\r])\n/.test(text))
