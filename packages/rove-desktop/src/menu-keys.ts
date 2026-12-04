import type { MenuItemConstructorOptions } from "electron"

export function fileMenu(isMac: boolean): MenuItemConstructorOptions {
  return {
    label: "File",
    submenu: isMac
      ? [{ role: "close", accelerator: "Command+Shift+W" }]
      : [{ role: "close" }, { type: "separator" }, { role: "quit" }],
  }
}

export function viewMenu(isMac: boolean, zoom: (step: -1 | 0 | 1) => void): MenuItemConstructorOptions {
  const zoomItems: MenuItemConstructorOptions[] = isMac
    ? [
        { label: "Actual Size", click: () => zoom(0) },
        { label: "Zoom In", click: () => zoom(1) },
        { label: "Zoom Out", click: () => zoom(-1) },
      ]
    : [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }]
  return {
    label: "View",
    submenu: [
      { role: "reload" },
      { role: "forceReload" },
      { role: "toggleDevTools" },
      { type: "separator" },
      ...zoomItems,
      { type: "separator" },
      { role: "togglefullscreen" },
    ],
  }
}
