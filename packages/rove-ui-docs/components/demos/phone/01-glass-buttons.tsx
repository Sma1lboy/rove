import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton, NavButton } from "@sma1lboy/rove-ui/phone.tsx"

const BEHIND = [
  "Fix the login redirect",
  "Rounding in refunds",
  "Search box in the session list",
  "Dark mode for the docs",
] as const

export default function PhoneGlassButtons() {
  return (
    <div className="relative w-full max-w-sm overflow-hidden rounded-panel bg-canvas">
      <div aria-hidden="true" className="-mt-7 flex flex-col gap-2 p-3 pt-0">
        {BEHIND.map((title, i) => (
          <div key={title} className="flex items-center gap-3 rounded-item bg-panel p-3">
            <span
              className={`size-8 flex-none rounded-full ${["bg-primary", "bg-info", "bg-success", "bg-warning"][i]}`}
            />
            <span className="min-w-0 truncate text-title font-medium">{title}</span>
          </div>
        ))}
      </div>
      <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3">
        <NavButton kind="back" label="Back" onClick={() => {}} />
        <span className="flex items-center gap-2">
          <GlassButton label="Routines" onClick={() => {}}>
            <Icon name="clock" size="lg" />
          </GlassButton>
          <NavButton kind="close" label="Close" onClick={() => {}} />
        </span>
      </div>
    </div>
  )
}
