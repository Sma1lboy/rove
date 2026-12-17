import type { MenuItemConstructorOptions } from "electron"

export type MenuKeys = Readonly<Record<string, string>>
type Run = (id: string) => void

const MODS: Readonly<Record<string, string>> = { cmd: "Command", ctrl: "Control", alt: "Alt", shift: "Shift" }
const NAMED: Readonly<Record<string, string>> = {
  return: "Return",
  space: "Space",
  escape: "Esc",
  tab: "Tab",
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  pageup: "PageUp",
  pagedown: "PageDown",
}
const INPUT_NAMED: Readonly<Record<string, string>> = {
  Enter: "return",
  " ": "space",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
}

export function accelerator(chord: string | undefined): string | undefined {
  const parts = (chord ?? "").split("+")
  const key = parts.pop() ?? ""
  const fn = /^f\d{1,2}$/.test(key)
  const name = NAMED[key] ?? (fn || /^[a-z0-9,./\\[\]=;'`-]$/.test(key) ? key.toUpperCase() : undefined)
  const mods = parts.map((part) => MODS[part])
  const held = parts.some((part) => part !== "shift")
  if (!name || mods.includes(undefined) || !(held || fn)) return undefined
  return [...mods, name].join("+")
}

export function inputChord(input: {
  readonly key: string
  readonly code?: string
  readonly control: boolean
  readonly meta: boolean
  readonly alt: boolean
  readonly shift: boolean
}): string {
  const letter = input.alt ? /^Key([A-Z])$/.exec(input.code ?? "")?.[1] : undefined
  const name = letter?.toLowerCase() ?? INPUT_NAMED[input.key] ?? input.key.toLowerCase()
  const mods = [input.control && "ctrl", input.meta && "cmd", input.alt && "alt", input.shift && "shift"]
  return [...mods.filter(Boolean), name].join("+")
}

export const chordSet = (keys: MenuKeys): ReadonlySet<string> => new Set(Object.values(keys))

export const pageOwns = (keys: MenuKeys | ReadonlySet<string>, input: Parameters<typeof inputChord>[0]): boolean => {
  const chord = inputChord(input)
  return keys instanceof Set ? keys.has(chord) : Object.values(keys).includes(chord)
}

export type BrowserViewShortcut = "reload" | "force-reload" | "close" | "back" | "forward"

export function browserViewShortcut(
  input: {
    readonly type?: string
    readonly key: string
    readonly code?: string
    readonly control: boolean
    readonly meta: boolean
    readonly alt: boolean
    readonly shift: boolean
  },
  isMac: boolean,
): BrowserViewShortcut | null {
  if (input.type && input.type !== "keyDown") return null
  const primary = isMac ? input.meta && !input.control : input.control && !input.meta
  if (!primary || input.alt) return null
  const codeKey =
    input.code === "KeyR"
      ? "r"
      : input.code === "KeyW"
        ? "w"
        : input.code === "BracketLeft"
          ? "["
          : input.code === "BracketRight"
            ? "]"
            : undefined
  const key = codeKey ?? input.key.toLowerCase()
  if (key === "r") return input.shift ? "force-reload" : "reload"
  if (key === "w" && !input.shift) return "close"
  if (key === "[" && !input.shift) return "back"
  if (key === "]" && !input.shift) return "forward"
  return null
}

export function cleanKeys(keys: unknown): MenuKeys {
  if (!keys || typeof keys !== "object") return {}
  const pairs = Object.entries(keys).filter(([id, chord]) => id.length < 80 && typeof chord === "string")
  return Object.fromEntries(pairs.slice(0, 200))
}

export function sameKeys(a: MenuKeys, b: MenuKeys): boolean {
  const aKeys = Object.keys(a)
  if (aKeys.length !== Object.keys(b).length) return false
  for (const k of aKeys) if (a[k] !== b[k]) return false
  return true
}

export function commandItem(label: string, id: string, keys: MenuKeys, run: Run): MenuItemConstructorOptions {
  const shown = accelerator(keys[id])
  return { label, click: () => run(id), ...(shown ? { accelerator: shown } : {}) }
}

export function fileMenu(isMac: boolean, keys: MenuKeys = {}, run: Run = () => {}): MenuItemConstructorOptions {
  const sessions: MenuItemConstructorOptions[] = [
    commandItem("New Session", "task.new.global", keys, run),
    commandItem("New Session Here", "chat.tab.new", keys, run),
    { type: "separator" },
    commandItem("Close Tab", "chat.tab.close", keys, run),
  ]
  return {
    label: "File",
    submenu: isMac
      ? [...sessions, { role: "close", accelerator: "Command+Shift+W" }]
      : [...sessions, { role: "close" }, { type: "separator" }, { role: "quit" }],
  }
}

export const editMenu: MenuItemConstructorOptions = {
  label: "Edit",
  submenu: [
    { role: "undo" },
    { role: "redo" },
    { type: "separator" },
    { role: "cut" },
    { role: "copy" },
    { role: "paste" },
    { role: "selectAll" },
  ],
}

function editMenuWith(keys: MenuKeys, run: Run): MenuItemConstructorOptions {
  const items = editMenu.submenu as MenuItemConstructorOptions[]
  return {
    ...editMenu,
    submenu: [...items, { type: "separator" }, commandItem("Find Session…", "sidebar.search.enter", keys, run)],
  }
}

export function viewMenu(
  isMac: boolean,
  zoom: (step: -1 | 0 | 1) => void,
  keys: MenuKeys = {},
  run: Run = () => {},
  reload?: (ignoreCache: boolean) => void,
): MenuItemConstructorOptions {
  const zoomItems: MenuItemConstructorOptions[] = isMac
    ? [
        { label: "Actual Size", accelerator: "Command+0", click: () => zoom(0) },
        { label: "Zoom In", accelerator: "Command+Plus", click: () => zoom(1) },
        {
          label: "Zoom In",
          accelerator: "Command+=",
          visible: false,
          acceleratorWorksWhenHidden: true,
          click: () => zoom(1),
        },
        { label: "Zoom Out", accelerator: "Command+-", click: () => zoom(-1) },
      ]
    : [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }]
  const reloadItems: MenuItemConstructorOptions[] = reload
    ? [
        { label: "Reload", accelerator: "CommandOrControl+R", click: () => reload(false) },
        { label: "Force Reload", accelerator: "Shift+CommandOrControl+R", click: () => reload(true) },
      ]
    : [{ role: "reload" }, { role: "forceReload" }]
  return {
    label: "View",
    submenu: [
      commandItem("Search Commands…", "palette.open", keys, run),
      commandItem("Show or Hide Files", "workspace.filesToggle", keys, run),
      commandItem("Split Right", "workspace.split.right", keys, run),
      commandItem("Split Down", "workspace.split.down", keys, run),
      { type: "separator" },
      ...reloadItems,
      { role: "toggleDevTools" },
      { type: "separator" },
      ...zoomItems,
      { type: "separator" },
      { role: "togglefullscreen" },
    ],
  }
}

export function goMenu(keys: MenuKeys, run: Run): MenuItemConstructorOptions {
  return {
    label: "Go",
    submenu: [
      commandItem("Inbox", "inbox.show", keys, run),
      commandItem("Routines", "automations.open", keys, run),
      commandItem("Next Session That Needs You", "attention.next", keys, run),
    ],
  }
}

export function windowMenu(keys: MenuKeys, run: Run): MenuItemConstructorOptions {
  return {
    label: "Window",
    submenu: [
      { role: "minimize" },
      { role: "zoom" },
      { type: "separator" },
      commandItem("Show Previous Tab", "chat.tab.cycle-prev", keys, run),
      commandItem("Show Next Tab", "chat.tab.cycle-next", keys, run),
      { type: "separator" },
      { role: "front" },
    ],
  }
}

export interface MenuDeps {
  readonly appName: string
  readonly isMac: boolean
  readonly keys: MenuKeys
  readonly run: Run
  readonly zoom: (step: -1 | 0 | 1) => void
  readonly reload?: (ignoreCache: boolean) => void
  readonly checkForUpdate: () => void
  readonly setProgram: () => void
  readonly openDocs: () => void
  readonly openInBrowser: () => void
  readonly showLog: () => void
  readonly exportDiagnostics: () => void
}

export function menuTemplate(deps: MenuDeps): MenuItemConstructorOptions[] {
  const { isMac, keys, run } = deps
  const update: MenuItemConstructorOptions = { label: "Check for Updates…", click: deps.checkForUpdate }
  const settings = commandItem("Settings…", "settings.open", keys, run)
  const appMenu: MenuItemConstructorOptions = {
    label: deps.appName,
    submenu: [
      { role: "about" },
      update,
      { type: "separator" },
      settings,
      { label: "Set Rove program…", click: deps.setProgram },
      { type: "separator" },
      { role: "services" },
      { type: "separator" },
      { role: "hide" },
      { role: "hideOthers" },
      { role: "unhide" },
      { type: "separator" },
      { role: "quit" },
    ],
  }
  const help: MenuItemConstructorOptions = {
    label: "Help",
    submenu: [
      commandItem("Keyboard Shortcuts", "help.open", keys, run),
      { label: "Docs and shortcuts", click: deps.openDocs },
      { label: "Open in the browser", click: deps.openInBrowser },
      ...(isMac ? [] : [settings, update]),
      { label: "Show log file", click: deps.showLog },
      { label: "Export diagnostics…", click: deps.exportDiagnostics },
      ...(isMac ? [] : [{ type: "separator" as const }, { role: "about" as const }]),
    ],
  }
  return [
    ...(isMac ? [appMenu] : []),
    fileMenu(isMac, keys, run),
    editMenuWith(keys, run),
    viewMenu(isMac, deps.zoom, keys, run, deps.reload),
    goMenu(keys, run),
    windowMenu(keys, run),
    help,
  ]
}
