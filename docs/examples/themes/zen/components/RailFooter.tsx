import React from "react"
import { Css, words } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly data: { readonly settingsLabel: string; readonly onOpenSettings: () => void }
}

/** The way to Settings, on the rail's last hairline. */
export default function RailFooter({ data, locale }: Props) {
  return (
    <footer className="zen-root zen-foot zen-rail-foot">
      <Css />
      <span />
      <button type="button" className="zen-foot-link" onClick={data.onOpenSettings}>
        {data.settingsLabel || words(locale).settings}
      </button>
    </footer>
  )
}
