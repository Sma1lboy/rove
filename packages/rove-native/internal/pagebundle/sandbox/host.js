(() => {
  const FRAME = __FRAME__
  const rt = window.__roveHost
  delete window.__roveHost
  let queue = Promise.resolve()
  const say = (m) => {
    queue = queue.then(() => rt.call("RoveFrame.Say", JSON.stringify(m))).catch(() => {})
  }
  let frame = null
  let still = null
  let ready = false
  let pending = null
  let port = null
  const start = () => {
    frame = document.createElement("iframe")
    frame.setAttribute("sandbox", "allow-scripts")
    frame.referrerPolicy = "no-referrer"
    frame.srcdoc = FRAME
    frame.onload = () => setTimeout(() => ready || say({ rove: "page", missing: true }), 1000)
    document.body.append(frame)
  }
  const pageIn = (source) => {
    const outer = frame.contentWindow
    for (let i = 0; i < outer.length; i++) if (outer[i] === source) return true
    return false
  }
  addEventListener("message", (event) => {
    if (!frame) return
    const data = event.data
    if (data && data.rove === "space" && data.hello === 1) {
      const [first] = event.ports
      if (!first || event.origin !== "null" || !pageIn(event.source)) return
      port = first
      port.onmessage = ({ data }) => say({ rove: "port", data })
      return say({ rove: "attach" })
    }
    if (event.source !== frame.contentWindow || !data || data.rove !== "page") return
    if (data.ready === true) {
      ready = true
      if (pending) frame.contentWindow.postMessage(pending, "*")
    }
    say(data)
  })
  rt.on("rove-frame", (text) => {
    const msg = JSON.parse(text)
    if (msg.show) {
      pending = msg.show
      still?.remove()
      still = null
      if (!frame) start()
      else if (ready) frame.contentWindow.postMessage(pending, "*")
    } else if (msg.port) {
      port?.postMessage(msg.port)
    } else if (typeof msg.still === "string") {
      frame?.remove()
      frame = null
      ready = false
      still?.remove()
      still = document.createElement("iframe")
      still.setAttribute("sandbox", "")
      still.referrerPolicy = "no-referrer"
      still.srcdoc = msg.still
      document.body.append(still)
    }
  })
  say({ rove: "host" })
})()
