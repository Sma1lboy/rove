import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useRef, useState } from "react"
import { t } from "../../i18n/index.ts"
import { openBrowser } from "../../panels/panel-state.ts"
import { PANEL_BANNER } from "../../ui/shell/panel.ts"
import { BrowserErrorCard } from "../browser-chrome.tsx"
import type { FrameMove } from "../browser-tabs.ts"
import { localAddress } from "../browser-url.ts"
import type { OnLeave } from "./page-keeper.ts"

const ROUND_MS = 20_000
const ROUND_MAX = 10
const SHOWN_MAX = 80

function shown(url: string): string {
  const { host, pathname } = new URL(url)
  const text = `${host}${pathname === "/" ? "" : pathname}`
  return text.length > SHOWN_MAX ? `${text.slice(0, SHOWN_MAX)}…` : text
}

interface Out {
  readonly on: string
  readonly url: string
  readonly stays: boolean
  readonly round: boolean
}

export function useLeaving(opts: {
  readonly taskId: string
  readonly url: string
  readonly reloads: number
  readonly machine: string
  readonly opens: (url: string) => boolean
  readonly onFollow: (from: string, url: string, how: FrameMove) => void
  readonly reload: () => void
}) {
  const { taskId, url, reloads, machine, opens, onFollow, reload } = opts
  const [last, setOut] = useState<Out | null>(null)
  const on = `${reloads} ${url}`
  const out = last?.on === on ? last : null
  const recent = useRef<readonly number[]>([])

  const onLeave: OnLeave = (from, { url: to, how, stays, tab }) => {
    const next = localAddress(to) ?? to
    if (!opens(next)) return setOut({ on, url: next, stays, round: false })
    const now = Date.now()
    recent.current = [...recent.current.filter((at) => now - at < ROUND_MS), now]
    if (recent.current.length > ROUND_MAX) {
      recent.current = []
      return setOut({ on, url: next, stays: false, round: true })
    }
    if (tab) return openBrowser(taskId, next, { newTab: true })
    if (next === url) return reload()
    onFollow(from, next, how)
  }

  if (!out) return { onLeave, card: null, banner: null }
  const said = t(out.round ? "browser.leadsRound" : "browser.leadsOut", { address: shown(out.url), machine })
  if (!out.stays)
    return {
      onLeave,
      card: <BrowserErrorCard message={said} retryable={out.round} externalHref={out.url} onRetry={reload} />,
      banner: null,
    }
  const close = t("browser.leadsOutClose")
  return {
    onLeave,
    card: null,
    banner: (
      <output className={PANEL_BANNER} data-browser-out="">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{said}</span>
        <a className="flex-none text-primary" href={out.url} target="_blank" rel="noopener noreferrer">
          {t("browser.openExternal")}
        </a>
        <Button variant="icon" title={close} aria-label={close} onClick={() => setOut(null)}>
          <Icon name="close" />
        </Button>
      </output>
    ),
  }
}
