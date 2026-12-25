import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { glass } from "@sma1lboy/rove-ui/glass.ts"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { tFrom, useLocale } from "../i18n/index.ts"
import { type DemoLoad, demoLoad } from "./transport.ts"

const COPY = {
  en: {
    label: "How fast the demo answers",
    live: "Loaded",
    slow: "Slow 1.5 s",
    hold: "Never answers",
    fail: "Fails",
    forget: "Forget last values",
  },
  zh: {
    label: "演示数据多快返回",
    live: "已加载",
    slow: "慢 1.5 秒",
    hold: "一直加载",
    fail: "读取失败",
    forget: "清掉旧值",
  },
}

function LoadSwitch() {
  useLocale()
  const mode = useSyncExternalStore(demoLoad.watch, demoLoad.get)
  const pick = (value: DemoLoad) => ({ value, label: tFrom(COPY, value) })
  return (
    <div
      data-demo-load
      className={`fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-overlay p-1.5 ${glass()}`}
    >
      <Segmented
        label={tFrom(COPY, "label")}
        value={mode ?? "live"}
        picks={[pick("live"), pick("slow"), pick("hold"), pick("fail")]}
        onPick={demoLoad.set}
      />
      <Button onClick={demoLoad.forget}>{tFrom(COPY, "forget")}</Button>
    </div>
  )
}

export function mountLoadSwitch(): void {
  const show = () => {
    if (demoLoad.get() === null || document.querySelector("[data-demo-load]")) return
    const host = document.body.appendChild(document.createElement("div"))
    createRoot(host).render(<LoadSwitch />)
  }
  demoLoad.watch(show)
  show()
}
