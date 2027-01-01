import { expect, test } from "bun:test"
import { ToastPill } from "@sma1lboy/rove-ui/toaster.tsx"
import { renderToStaticMarkup } from "react-dom/server"

const NAME = "Change the title of the first page to tonight's moon phase and say why it changes like that"
const lines = (html: string) =>
  [...html.matchAll(/<span class="([^"]*line-clamp-(\d)[^"]*)">([^<]*)</g)].map(([, , many, text]) => [many, text])

test("a session named by its whole first sentence takes one line of its notice, the question stands under it", () => {
  const about = { name: NAME, state: "Needs input", ask: "Which colour?" }
  const pill = (item: object) =>
    renderToStaticMarkup(
      <ToastPill
        onClose={() => {}}
        item={{ id: 1, tone: "question", text: `${NAME} · Needs input`, action: { label: "Open", run() {} }, ...item }}
      />,
    ).replaceAll("&#x27;", "'")
  expect(lines(pill({ about }))).toEqual([
    ["1", NAME],
    ["2", "Which colour?"],
  ])
  expect(pill({ about })).toContain("Needs input")
  expect(lines(pill({ about: { ...about, ask: undefined } }))).toEqual([["1", NAME]])
})
