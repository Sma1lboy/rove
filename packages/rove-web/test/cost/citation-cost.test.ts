import { expect, test } from "bun:test"
import { withoutMemoryCitations } from "@sma1lboy/rove-core/engine/adapters/codex-local/citation.ts"
import { stepsOf } from "./regex-steps.ts"

const OPEN = "<oai-mem-citation>\n"
const CLOSE = "</oai-mem-citation>"

test.each([
  ["a closing block that never closes its parts", (n: number) => `${OPEN}${"<citation_entries>a".repeat(n)}\n${CLOSE}`],
  ["very many closing blocks", (n: number) => `Done.\n${`${OPEN}${CLOSE}\n`.repeat(n)}`],
])("%s takes as many steps as it is long", (_, tail) => {
  const steps = (n: number) => {
    const text = tail(n)
    return stepsOf(() => withoutMemoryCitations(text)) + text.length
  }
  expect(steps(800) / steps(200)).toBeLessThan(5)
})
