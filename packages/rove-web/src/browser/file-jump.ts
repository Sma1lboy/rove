export interface FileJump {
  readonly line: number
  readonly at: number
}

let made = 0
let taken = 0

export const jumpTo = (line: number): FileJump => ({ line, at: ++made })

export const jumpWaits = (jump: FileJump | undefined): jump is FileJump => jump !== undefined && jump.at > taken

export function takeJump(jump: FileJump): void {
  taken = Math.max(taken, jump.at)
}
