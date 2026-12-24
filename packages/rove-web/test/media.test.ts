import { expect, test } from "bun:test"
import { artifactKind, mediaUrlKind } from "../src/artifacts/artifact.ts"

test("a recording is known by its extension, whatever the case", () => {
  expect(["a.mp4", "A.MOV", "b.webm", "c.mp3", "d.WAV", "e.opus", "f.mp4.txt"].map(artifactKind)).toEqual([
    "video",
    "video",
    "video",
    "audio",
    "audio",
    "audio",
    null,
  ])
})

test("an outside recording plays only from an https address whose path names one", () => {
  expect(mediaUrlKind("https://a.test/v/intro.MP4?t=3#x")).toBe("video")
  expect(mediaUrlKind("https://a.test/tone.mp3")).toBe("audio")
  for (const href of [
    "http://a.test/a.mp4",
    "https://a.test/?f=a.mp4",
    "https://github.com/o/r/blob/main/a.mp4",
    "javascript:a.mp4",
    "https://",
    "a.mp4",
  ])
    expect(mediaUrlKind(href)).toBeNull()
})
