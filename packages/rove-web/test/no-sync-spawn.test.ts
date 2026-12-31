import { expect, test } from "bun:test"

test("no test here starts a process synchronously: on Linux, Bun 1.3.14 then fails the test files after it; use runApart", async () => {
  const found: string[] = []
  for await (const path of new Bun.Glob("**/*.{ts,tsx}").scan(import.meta.dir))
    if (/\b(?:spawn|exec|execFile)Sync\(/.test(await Bun.file(`${import.meta.dir}/${path}`).text())) found.push(path)
  expect(found).toEqual([])
})
