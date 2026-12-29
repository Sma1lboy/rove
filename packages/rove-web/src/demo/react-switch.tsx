import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { glass } from "@sma1lboy/rove-ui/glass.ts"
import { createRoot } from "react-dom/client"
import { tFrom, useLocale } from "../i18n/index.ts"
import { REACT_CASES, reactChatPlay } from "./react-chat.ts"

const COPY = {
  en: {
    label: "What you send Yuzu",
    ok: "An instruction",
    joke: "A joke",
    news: "Good news",
    ask: "A question",
    pair: "Two in a row",
  },
  zh: {
    label: "给 Yuzu 发什么",
    ok: "一句吩咐",
    joke: "一个玩笑",
    news: "好消息",
    ask: "一个问题",
    pair: "连发两条",
  },
}

function ReactSwitch() {
  const lang = useLocale()
  return (
    <div
      data-demo-react
      className={`fixed top-2 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-md p-1.5 ${glass()}`}
    >
      <span className="px-1 font-sans text-meta text-muted-foreground">{tFrom(COPY, "label")}</span>
      {REACT_CASES.map((which) => (
        <Button key={which} size="sm" data-demo-react-case={which} onClick={() => reactChatPlay(which, lang)}>
          {tFrom(COPY, which)}
        </Button>
      ))}
    </div>
  )
}

export function mountReactSwitch(): void {
  const host = document.body.appendChild(document.createElement("div"))
  createRoot(host).render(<ReactSwitch />)
}
