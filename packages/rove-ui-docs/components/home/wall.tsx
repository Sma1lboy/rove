"use client"
import { NavCard, PairCard, SettingsCard, StatesCard, WorktreeCard } from "@/components/home/piece-cards"
import { SessionCards } from "@/components/home/session-cards"
import { LOOKS, useLook, useSetMode } from "@/lib/look"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Toaster } from "@sma1lboy/rove-ui/toaster.tsx"

const MODES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const

export function Wall() {
  const { look, pick, style, dark } = useLook()
  const setMode = useSetMode()
  return (
    <section aria-labelledby="try" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-1.5">
          <h2 id="try" className="font-semibold text-2xl tracking-tight sm:text-3xl">
            Everything here works
          </h2>
          <p className="text-muted-foreground">
            Open a session, send a message, rename the branch. Then try it in a plain shadcn theme.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Colours" value={look} picks={LOOKS} onPick={pick} />
          <Segmented label="Mode" value={dark ? "dark" : "light"} picks={MODES} onPick={setMode} />
        </div>
      </div>
      <div
        style={style}
        className="-mx-3 rounded-[calc(var(--radius-panel)+12px)] bg-canvas p-3 text-body text-foreground transition-colors duration-200 motion-reduce:transition-none"
      >
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-12">
          <SessionCards />
          <StatesCard />
          <NavCard />
          <WorktreeCard />
          <SettingsCard />
          <PairCard />
        </div>
        <Toaster theme={dark ? "dark" : "light"} />
      </div>
    </section>
  )
}
