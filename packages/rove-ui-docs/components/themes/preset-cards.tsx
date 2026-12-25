"use client"
import { themeStyle } from "@/lib/look"
import { PRESETS, type Theme, paletteOf, sameTheme } from "@/lib/presets"
import { useLang } from "@/lib/use-lang"

export function PresetCards({
  theme,
  dark,
  onPick,
  className = "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
}: {
  theme: Theme
  dark: boolean
  onPick: (theme: Theme) => void
  className?: string
}) {
  const { t: { site: c } } = useLang()
  return (
    <div role="group" aria-label={c.themes} className={`grid gap-3 ${className}`}>
      {PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          aria-pressed={sameTheme(preset.theme, theme)}
          onClick={() => onPick(preset.theme)}
          className="group flex min-w-0 cursor-pointer overflow-hidden rounded-panel border-none p-0 text-left outline-2 outline-transparent outline-offset-2 transition-[outline-color,scale] duration-120 ease-out hover:outline-border focus-visible:outline-ring active:scale-98 aria-pressed:outline-primary motion-reduce:transition-none motion-reduce:active:scale-none"
        >
          <span
            style={themeStyle(paletteOf(preset.theme, dark ? "dark" : "light"), dark)}
            className="flex min-w-0 flex-1 flex-col gap-3 rounded-[inherit] border-hairline border-border bg-canvas p-edge-2 text-foreground"
          >
            <span
              aria-hidden="true"
              className="flex items-center gap-1.5 rounded-[max(var(--radius-item),calc(var(--radius-panel)-8px))] bg-panel p-2.5"
            >
              <span className="h-5 w-10 rounded-control bg-primary" />
              <span className="h-5 w-7 rounded-control bg-control" />
              <span className="ml-auto h-5 w-5 rounded-control bg-selected" />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5 px-1.5 pb-1.5">
              <span className="truncate font-medium text-body">{preset.label}</span>
              <span className="line-clamp-2 text-meta text-muted-foreground leading-normal">
                {c.presetNotes[preset.id]}
              </span>
            </span>
          </span>
        </button>
      ))}
    </div>
  )
}
