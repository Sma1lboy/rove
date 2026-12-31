export const MACHINE_MADE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw terminal reports is the point
  /\x1b\[[?>=]?[0-9;]*(?:[cnRtIO]|\$y)|\x1b\[<[0-9;]+[Mm]|\x1b\[\?[0-9;]*u|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[P_][^\x1b]*\x1b\\/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw mouse reports is the point
const CLICK = /\x1b\[<[0-2];\d+;\d+M/

export const typedByHand = (data: string): boolean => CLICK.test(data) || data.replace(MACHINE_MADE, "") !== ""
