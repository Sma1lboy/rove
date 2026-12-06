const MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform)

export const DICTATE_CODE = MAC ? "MetaRight" : "ControlRight"
export const DICTATE_LABEL = MAC ? "⌘" : "Ctrl"
