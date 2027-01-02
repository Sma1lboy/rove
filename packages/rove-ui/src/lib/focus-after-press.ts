const TOUCH_QUERY = "(hover: none) and (pointer: coarse)"

const coarse = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(TOUCH_QUERY).matches

export function focusAfterPress(
  target: HTMLElement | null | undefined,
  scope?: Element | null,
  touch = coarse(),
): void {
  if (!target || touch || typeof document === "undefined") return
  const active = document.activeElement
  const loose = !active || active === document.body || active === document.documentElement
  if (!loose && !(scope && active && scope.contains(active))) return
  target.focus({ preventScroll: true })
}

export function focusBoxAfterPress(button: HTMLButtonElement): void {
  focusAfterPress(button.form?.querySelector("textarea"), button.form)
}

export function keepBoxFocus(event: { currentTarget: HTMLButtonElement; preventDefault: () => void }): void {
  if (event.currentTarget.form?.querySelector("textarea") === document.activeElement) event.preventDefault()
}
