export function spacePageKeys(port: MessagePort): void {
  let chords: readonly string[] = []
  port.addEventListener("message", ({ data }) => {
    if (data.type === "start") chords = data.keys
  })
  window.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) return
    const mods = [event.ctrlKey && "ctrl", event.metaKey && "cmd", event.altKey && "alt", event.shiftKey && "shift"]
    const chord = [...mods.filter(Boolean), event.key.toLowerCase()].join("+")
    if (!chords.includes(chord)) return
    event.preventDefault()
    port.postMessage({ type: "key", chord })
  })
}
