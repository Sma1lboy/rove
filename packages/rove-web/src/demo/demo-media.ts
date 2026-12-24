const on = new URLSearchParams(globalThis.location?.search ?? "").has("media")
const HOME = "/Users/demo/.rove/bots/yuzu/shots"

export const demoReplyMedia = (turn: number, total: number): string =>
  on && turn === total
    ? [
        "",
        "",
        `I recorded the fix: [clip.webm](${HOME}/clip.webm)`,
        "",
        `The sound on its own: [tone.wav](${HOME}/tone.wav)`,
        "",
        "From the docs: https://media.test/intro.webm",
        "",
        `These two do not play: [broken.mp4](${HOME}/broken.mp4) and [gone.mp4](${HOME}/gone.mp4)`,
      ].join("\n")
    : ""

export function demoMediaReply(op: string, args: Record<string, unknown>): { url: string; size: number } | null {
  if (!on || op !== "media.open") return null
  const name = String(args.path).split("/").pop()
  if (name === "gone.mp4") throw new Error("no such file")
  return { url: `/media/${name}`, size: 34_800_000 }
}
