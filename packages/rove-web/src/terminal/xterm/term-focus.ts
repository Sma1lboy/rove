export const TERMINAL = ".xterm, .gespenst, [data-native-ghostty]"
export const TERMINAL_INPUT = "textarea.xterm-helper-textarea, textarea.gespenst__input, [data-native-ghostty] textarea"

export function reclaimTerminalSize(sized: () => boolean, refit: () => void, claim: () => void) {
  const reclaim = () => {
    if (document.visibilityState !== "visible" || !sized()) return
    refit()
    claim()
  }
  document.addEventListener("visibilitychange", reclaim)
  window.addEventListener("focus", reclaim)
  return {
    reclaim,
    dispose() {
      document.removeEventListener("visibilitychange", reclaim)
      window.removeEventListener("focus", reclaim)
    },
  }
}
