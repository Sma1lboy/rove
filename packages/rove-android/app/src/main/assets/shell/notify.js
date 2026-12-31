;(() => {
  const host = window.__roveHost
  if (!host || window.__roveNotices || "Notification" in window || location.hostname === "appassets.androidplatform.net") return

  let permission = "default"
  const learn = (now) => (typeof now === "string" ? (permission = now) : permission)
  const look = () => host.query("notices").then(learn)
  const post = (title, options) =>
    host.tell(
      "notice",
      JSON.stringify({
        title: String(title),
        body: String(options?.body ?? ""),
        tag: String(options?.tag ?? ""),
        task: String(options?.data?.taskId ?? ""),
      }),
    )

  window.Notification = class extends EventTarget {
    static get permission() {
      return permission
    }
    static requestPermission(done) {
      const asked = host.query("noticesAsk").then(learn)
      if (done) void asked.then(done)
      return asked
    }
    onclick = null
    constructor(title, options) {
      super()
      this.title = String(title)
      this.body = String(options?.body ?? "")
      this.tag = String(options?.tag ?? "")
      this.data = options?.data ?? null
      post(title, options)
    }
    close() {
      host.tell("noticeClose", this.tag)
    }
  }
  if (window.ServiceWorkerRegistration) {
    ServiceWorkerRegistration.prototype.showNotification = async (title, options) => post(title, options)
  }

  window.__roveNotices = look
  void look()
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && look())
})()
