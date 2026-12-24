import { glass } from "@sma1lboy/rove-ui/glass.ts"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState, useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { tFrom, useLocale } from "../i18n/index.ts"
import { DEMO_POSES, type DemoPose } from "./poses.ts"
import { demoPose } from "./transport.ts"

const COPY = {
  en: {
    bot: "Which bot",
    label: "What the bot is doing",
    idle: "Idle",
    working: "Working",
    waiting: "Waiting for you",
    done: "Done, unread",
    failed: "Failed",
    asleep: "Paused",
  },
  zh: {
    bot: "哪个 Bot",
    label: "Bot 现在的状态",
    idle: "空闲",
    working: "干活",
    waiting: "等回答",
    done: "做完没看",
    failed: "出错",
    asleep: "暂停",
  },
}

function PoseSwitch() {
  useLocale()
  const bots = demoPose.bots()
  const [bot, setBot] = useState(bots.at(-1)?.id ?? "")
  const pose = useSyncExternalStore(demoPose.watch, () => demoPose.get(bot))
  return (
    <div
      data-demo-pose
      className={`fixed top-2 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-md p-1.5 ${glass()}`}
    >
      <Segmented
        label={tFrom(COPY, "bot")}
        value={bot}
        picks={bots.map((it) => ({ value: it.id, label: it.name }))}
        onPick={setBot}
      />
      <Segmented
        label={tFrom(COPY, "label")}
        value={pose ?? ""}
        picks={DEMO_POSES.map((value) => ({ value, label: tFrom(COPY, value) }))}
        onPick={(value) => demoPose.set(bot, value as DemoPose)}
      />
    </div>
  )
}

export function mountPoseSwitch(): void {
  const host = document.body.appendChild(document.createElement("div"))
  createRoot(host).render(<PoseSwitch />)
}
