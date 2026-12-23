import { expect, test } from "bun:test"
import { LanguageSupport } from "@codemirror/language"
import type { TaskRow } from "rove-bridge/protocol"
import { languageFor } from "../src/editor/language.ts"
import { canEdit } from "../src/files/file-source.ts"

test("the editor colours a file by its name, and leaves an unknown one plain", async () => {
  for (const name of ["a.tsx", "main.go", "x.py", "Dockerfile", "data.json", "style.css"])
    expect(await languageFor(name)).toBeInstanceOf(LanguageSupport)
  expect(await languageFor("LICENSE")).toEqual([])
})

test("text can be edited; pictures, PDFs, recordings and files of an ssh project cannot", () => {
  const task = (repo: string) => ({ repo }) as TaskRow
  const paths = ["a.ts", "README.md", "logo.svg", "Makefile", "logo.png", "spec.pdf", "clip.mp4", "talk.mp3", "."]
  expect(paths.filter((path) => canEdit(path, task("/work/app")))).toEqual(paths.slice(0, 4))
  expect(canEdit("a.ts", task("ssh://dev@box/srv"))).toBe(false)
})
