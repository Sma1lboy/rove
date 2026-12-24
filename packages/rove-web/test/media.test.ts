import { expect, test } from "bun:test"
import { artifactKind } from "../src/artifacts/artifact.ts"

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
