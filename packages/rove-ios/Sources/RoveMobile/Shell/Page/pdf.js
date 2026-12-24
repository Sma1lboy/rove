;(() => {
  const say = (message) => webkit.messageHandlers.pdf.postMessage(message)
  const { of, read } = window.__roveBlobs
  const sent = new Map()
  const frames = window.__roveFrames('iframe[src^="blob:"]', (el, id, box) => {
    if (!box) {
      if (sent.delete(id)) say({ frame: id, gone: true })
      return
    }
    const url = el.src
    const file = of(url)?.type === "application/pdf" ? of(url) : undefined
    if (file) {
      el.style.pointerEvents = "none"
      el.parentElement.style.overflowX = "clip"
    }
    if (file || sent.has(id)) say({ frame: id, ...box })
    if (!file || sent.get(id) === url) return
    sent.set(id, url)
    void read(file).then(({ data }) => sent.get(id) === url && say({ frame: id, url, name: el.title, data }))
  })
  window.__rovePdf = { still: frames.still }
})()
