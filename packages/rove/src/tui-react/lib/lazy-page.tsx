/** @jsxImportSource @opentui/react */

import { type ComponentType, type ReactNode, Suspense, createElement, lazy, useState } from "react"

const preloads: (() => Promise<unknown>)[] = []

export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): (props: P) => ReactNode {
  let ready: ComponentType<P> | undefined
  let pending: Promise<ComponentType<P>> | undefined
  const get = () => {
    pending ??= load().then((page) => {
      ready = page
      return page
    })
    return pending
  }
  preloads.push(get)
  const Lazy = lazy(() => get().then((page) => ({ default: page })))
  return function LazyPage(props: P) {
    const [Page] = useState<ComponentType<P>>(() => ready ?? (Lazy as unknown as ComponentType<P>))
    return <Suspense fallback={null}>{createElement(Page, props)}</Suspense>
  }
}

export function preloadLazyPages(): void {
  for (const load of preloads) load().catch(() => {})
}
