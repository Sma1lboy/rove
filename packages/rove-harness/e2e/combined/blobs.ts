import type { Page } from "@playwright/test"

export const keepBlobs = (page: Page) =>
  page.addInitScript(() => {
    const made = new Map<string, Blob>()
    const make = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (of) => {
      const url = make(of)
      if (of instanceof Blob) made.set(url, of)
      return url
    }
    Reflect.set(window, "blobOf", (url: string) => made.get(url))
  })
