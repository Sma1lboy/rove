import type { Drafts } from "../text-drafts.ts"

export function keepOnLeaving(
  drafts: Drafts,
  claim: (left?: boolean) => void,
  page: Pick<EventTarget, "addEventListener">,
  isHidden: () => boolean,
): void {
  page.addEventListener("pageshow", () => {
    drafts.leaving(false)
    claim()
  })
  page.addEventListener("pagehide", () => {
    drafts.leaving(true)
    drafts.flush(true)
    claim(true)
  })
  page.addEventListener("visibilitychange", () => drafts.flush(isHidden()))
  page.addEventListener("beforeunload", (e) => {
    if (drafts.fitsHere()) return
    if (!drafts.atRisk()) drafts.flush(true)
    if (!drafts.atRisk()) return
    e.preventDefault()
    setTimeout(() => drafts.flush(true, false))
  })
}
