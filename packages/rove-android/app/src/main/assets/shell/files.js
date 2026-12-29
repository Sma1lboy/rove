;(() => {
  const host = window.__roveHost
  if (!host || window.__roveFiles) return

  const KEEP_MS = 30_000
  const files = new Map()
  const make = URL.createObjectURL.bind(URL)
  const drop = URL.revokeObjectURL.bind(URL)
  URL.createObjectURL = (from) => {
    const url = make(from)
    if (from instanceof Blob && !/javascript|css/.test(from.type)) files.set(url, from)
    return url
  }
  URL.revokeObjectURL = (url) => {
    drop(url)
    setTimeout(() => files.delete(url), KEEP_MS)
  }
  const bytes = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(",")[1] ?? "")
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
  window.__roveFiles = { of: (url) => files.get(url), bytes }

  const hand = async (ask, file, name) => host.tell(ask, JSON.stringify({ name, type: file.type, data: await bytes(file) }))
  const take = (link) => {
    const file = files.get(link.href)
    if (!file) return false
    if (link.hasAttribute("download")) void hand("save", file, link.download)
    else if (link.target === "_blank") void hand("open", file, link.parentElement?.querySelector("iframe[title]")?.title ?? "")
    else return false
    return true
  }
  const click = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function () {
    if (!take(this)) click.call(this)
  }
  addEventListener(
    "click",
    (e) => {
      const link = e.target instanceof Element && e.target.closest("a[href^='blob:']")
      if (link && take(link)) e.preventDefault()
    },
    true,
  )
})()
