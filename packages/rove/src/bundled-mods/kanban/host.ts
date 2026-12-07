import type { PageHost } from "../../tui-react/pages/host-api"

let bound: PageHost | undefined

export function bindHost(host: PageHost): void {
  bound = host
}

export function host(): PageHost {
  if (!bound) throw new Error("kanban: the page host is not bound yet")
  return bound
}

export function hostFn<F extends (...args: never[]) => unknown>(pick: (h: PageHost) => F): F {
  return ((...args: Parameters<F>) => pick(host())(...args)) as F
}
