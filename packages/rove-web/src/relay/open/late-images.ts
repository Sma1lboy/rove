import type { LateUrls } from "./files.ts"

const EMPTY = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==#rove:"
const MARKED = /data:image\/gif;base64,[\w+/=]+#rove:([^"')\s]+)/g

export const pathIn = (url: string): string | null => (url.startsWith(EMPTY) ? url.slice(EMPTY.length) : null)
export const fileUrl =
  (urls: Pick<LateUrls, "ready">) =>
  (path: string): string =>
    urls.ready.get(path) ?? EMPTY + path

export function watchImages(urls: LateUrls, root: Node = document): void {
  const fill = (el: Element): void => {
    for (const name of ["src", "srcset", "style"]) {
      const text = el.getAttribute(name)
      if (!text?.includes("#rove:")) continue
      const paths = [...new Set([...text.matchAll(MARKED)].map((m) => m[1] as string))]
      Promise.all(paths.map((path) => urls.url(path))).then(
        () => {
          const now = el.getAttribute(name)
          const next = now?.replace(MARKED, (same, path: string) => urls.ready.get(path) ?? same)
          if (next && next !== now) el.setAttribute(name, next)
        },
        () => {},
      )
    }
  }
  const look = (node: Node): void => {
    if (!(node instanceof Element)) return
    fill(node)
    for (const el of node.querySelectorAll("img, source, [style*='#rove:']")) fill(el)
  }
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === "attributes") fill(change.target as Element)
      else for (const node of change.addedNodes) look(node)
    }
  }).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "srcset", "style"] })
}
