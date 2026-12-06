const VERSION = "1.0.0"

function announce() {
  document.documentElement.dataset.kitXDraftExt = VERSION
  window.postMessage({ type: "KIT_X_DRAFT_READY", version: VERSION }, "*")
}

announce()

window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data || typeof event.data !== "object") return
  if (event.data.type === "KIT_X_DRAFT_PING") {
    announce()
    return
  }
  if (event.data.type !== "KIT_SAVE_X_DRAFT") return
  const { requestId, payload } = event.data
  try {
    const port = chrome.runtime.connect({ name: "kit-x-draft" })
    port.onMessage.addListener((msg) => {
      window.postMessage({ type: "KIT_SAVE_X_DRAFT_EVENT", requestId, ...msg }, "*")
    })
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message
      if (err) {
        window.postMessage({ type: "KIT_SAVE_X_DRAFT_EVENT", requestId, stage: "error", error: err }, "*")
      }
    })
    port.postMessage({ type: "START_DRAFT", payload })
  } catch (err) {
    window.postMessage(
      { type: "KIT_SAVE_X_DRAFT_EVENT", requestId, stage: "error", error: String(err?.message || err) },
      "*",
    )
  }
})
