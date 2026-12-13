import AppKit
import UserNotifications
import WebKit

final class Shim: NSObject, WKScriptMessageHandlerWithReply, UNUserNotificationCenterDelegate {
    weak var main: MainWindow?
    var onKeys: (([String: String]) -> Void)?
    var extraScript = ""
    var extraCalls: [String: (Any?, @escaping (Any?) -> Void) -> Void] = [:]
    private var pendingFolder: String?
    private var notices: [String: String] = [:]
    private static var permission = "default"
    private static let fromRemote: Set = ["computers.home", "menu.setKeys", "notify.request", "notify.show", "notify.close",
                                          "notify.permission", "clipboard.readText", "clipboard.read", "clipboard.write", "window.drag", "window.zoom"]

    static func loadPermission(_ then: @escaping () -> Void) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            DispatchQueue.main.async {
                permission = settings.authorizationStatus == .notDetermined ? "default"
                    : settings.authorizationStatus == .denied ? "denied" : "granted"
                then()
            }
        }
    }

    func install(_ config: WKWebViewConfiguration, localOrigin: String) {
        UNUserNotificationCenter.current().delegate = self
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "rove")
        config.userContentController.addUserScript(WKUserScript(
            source: Shim.script(localOrigin: localOrigin, permission: Shim.permission, extra: extraScript),
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    func openFolder(_ path: String) {
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: path, isDirectory: &isDir), isDir.boolValue else { return }
        if let main, main.showsLocalPage, !main.web.isLoading { main.emit("folders.open", path) } else { pendingFolder = path }
        AppDelegate.shared.showWindow()
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let o = message.frameInfo.securityOrigin
        let origin = o.port == 0 ? "\(o.protocol)://\(o.host)" : "\(o.protocol)://\(o.host):\(o.port)"
        guard message.frameInfo.isMainFrame, let main, let body = message.body as? [String: Any],
              let name = body["name"] as? String,
              origin == main.localOrigin || (origin == main.remoteOrigin && Shim.fromRemote.contains(name)) else {
            return replyHandler(nil, "unauthorized sender")
        }
        let local = origin == main.localOrigin
        let args = body["args"]
        let reply: (Any?) -> Void = { replyHandler($0, nil) }
        switch name {
        case "menu.setKeys":
            if local, let keys = args as? [String: Any] {
                onKeys?(keys.compactMapValues { $0 as? String }.filter { $0.key.count < 80 })
            }
            reply(nil)
        case "folders.pick": pickFolder(args as? String, reply)
        case "folders.take":
            reply(pendingFolder)
            pendingFolder = nil
        case "computers.open":
            guard let url = (args as? String).flatMap(URL.init(string:)), ["http", "https"].contains(url.scheme ?? "") else {
                return reply(false)
            }
            main.openRemote(url)
            reply(true)
        case "computers.home":
            main.goHome()
            reply(true)
        case "notify.request":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
                DispatchQueue.main.async {
                    Shim.permission = granted ? "granted" : "denied"
                    reply(Shim.permission)
                }
            }
        case "notify.permission": Shim.loadPermission { reply(Shim.permission) }
        case "notify.show": notify(args as? [String: Any] ?? [:], reply)
        case "notify.close":
            if let id = args as? String, let key = notices.first(where: { $0.value == id })?.key {
                UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [key])
                notices[key] = nil
            }
            reply(nil)
        case "clipboard.readText": reply(NSPasteboard.general.string(forType: .string) ?? "")
        case "clipboard.read": reply(readClipboard())
        case "clipboard.write":
            writeClipboard(args as? [[String: Any]] ?? [])
            reply(nil)
        case "window.drag":
            if NSEvent.pressedMouseButtons & 1 == 1, let event = main.web.lastMouseDown { main.window.performDrag(with: event) }
            reply(nil)
        case "window.zoom":
            switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
            case "Minimize": main.window.miniaturize(nil)
            case "None": break
            default: main.window.zoom(nil)
            }
            reply(nil)
        default:
            guard let handler = extraCalls[name] else { return replyHandler(nil, "unknown call \(name)") }
            handler(args, reply)
        }
    }

    private func pickFolder(_ start: String?, _ reply: @escaping (Any?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        let dir = (start.map { ($0 as NSString).expandingTildeInPath }) ?? NSHomeDirectory()
        panel.directoryURL = URL(fileURLWithPath: dir)
        guard let window = main?.window else { return reply(nil) }
        panel.beginSheetModal(for: window) { reply($0 == .OK ? panel.url?.path : nil) }
    }

    private func notify(_ args: [String: Any], _ reply: @escaping (Any?) -> Void) {
        guard let id = args["id"] as? String else { return reply(nil) }
        let content = UNMutableNotificationContent()
        content.title = args["title"] as? String ?? ""
        content.body = args["body"] as? String ?? ""
        content.sound = .default
        let tag = args["tag"] as? String ?? ""
        let key = tag.isEmpty ? id : tag
        notices[key] = id
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: key, content: content, trigger: nil)) {
            if let err = $0 { log("notification: \(err.localizedDescription)") }
        }
        reply(nil)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        let key = response.notification.request.identifier
        DispatchQueue.main.async { [self] in
            AppDelegate.shared.showWindow()
            if let id = notices[key] { main?.emit("notify.click", id) }
            done()
        }
    }

    private func readClipboard() -> [String: String] {
        let board = NSPasteboard.general
        var out: [String: String] = [:]
        if let png = board.data(forType: .png) ?? board.data(forType: .tiff).flatMap({
            NSBitmapImageRep(data: $0)?.representation(using: .png, properties: [:])
        }) { out["image/png"] = png.base64EncodedString() }
        if let pdf = board.data(forType: .pdf) { out["application/pdf"] = pdf.base64EncodedString() }
        if let text = board.string(forType: .string) { out["text/plain"] = Data(text.utf8).base64EncodedString() }
        return out
    }

    private func writeClipboard(_ items: [[String: Any]]) {
        let board = NSPasteboard.general
        board.clearContents()
        for item in items {
            let type = item["type"] as? String ?? ""
            if let text = item["text"] as? String {
                board.setString(text, forType: type == "text/html" ? .html : .string)
            } else if let data = (item["data"] as? String).flatMap({ Data(base64Encoded: $0) }) {
                if type == "image/png" { board.setData(data, forType: .png) }
                if type == "application/pdf" { board.setData(data, forType: .pdf) }
            }
        }
    }

    private static func json(_ value: String) -> String {
        (try? JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed))
            .flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
    }

    static func script(localOrigin: String, permission: String, extra: String) -> String {
        """
        (() => {
          const handler = window.webkit?.messageHandlers?.rove
          if (!handler) return
          const isLocal = location.origin === \(json(localOrigin))
          const call = (name, args) => handler.postMessage({ name, args: args ?? null })
          const send = (name, args) => void call(name, args).catch(() => {})
          const listeners = new Map()
          const on = (channel, fn) => {
            const set = listeners.get(channel) ?? new Set()
            listeners.set(channel, set.add(fn))
            return () => void set.delete(fn)
          }
          Object.defineProperty(window, "__roveDesktopEmit", { value: (channel, payload) => {
            for (const fn of listeners.get(channel) ?? []) try { fn(payload) } catch (err) { console.error(err) }
          } })
          const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
          const base64 = async (blob) => {
            const buf = new Uint8Array(await blob.arrayBuffer())
            let s = ""
            for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
            return btoa(s)
          }

          const menu = { setKeys: (keys) => send("menu.setKeys", keys), onCommand: (fn) => on("menu.command", fn) }
          const dropped = new Map()
          on("drop.paths", (paths) => {
            dropped.clear()
            for (const p of paths) dropped.set(p.slice(p.lastIndexOf("/") + 1), p)
          })
          const folders = {
            pick: (start) => call("folders.pick", start ?? null),
            take: () => call("folders.take"),
            pathOf: (file) => dropped.get(file.name) ?? file.name,
            onOpen: (fn) => on("folders.open", fn),
          }
          const extra = {}
          \(extra)
          Object.defineProperty(window, "roveDesktop", { value: Object.freeze(isLocal
            ? { menu, folders, computers: { open: (url) => call("computers.open", url) }, platform: "darwin", ...extra }
            : { menu, computers: { home: () => call("computers.home") }, platform: "darwin" }) })

          let permission = \(json(permission))
          call("notify.permission").then((p) => { permission = p }, () => {})
          const notices = new Map()
          let seq = 0
          class RoveNotification extends EventTarget {
            static get permission() { return permission }
            static async requestPermission(done) {
              permission = await call("notify.request")
              done?.(permission)
              return permission
            }
            constructor(title, options = {}) {
              super()
              Object.assign(this, { title: String(title), body: options.body ?? "", tag: options.tag ?? "",
                data: options.data ?? null, icon: options.icon ?? "", onclick: null, onclose: null, onshow: null,
                onerror: null, id: `n${++seq}` })
              notices.set(this.id, this)
              send("notify.show", { id: this.id, title: this.title, body: this.body, tag: this.tag })
            }
            close() {
              notices.delete(this.id)
              send("notify.close", this.id)
            }
          }
          on("notify.click", (id) => {
            const notice = notices.get(id)
            if (!notice) return
            const event = new Event("click")
            notice.onclick?.(event)
            notice.dispatchEvent(event)
          })
          Object.defineProperty(window, "Notification", { value: RoveNotification, configurable: true, writable: true })
          if (window.ServiceWorkerRegistration) {
            ServiceWorkerRegistration.prototype.showNotification = async function (title, options = {}) {
              const notice = new RoveNotification(title, options)
              notice.onclick = () => {
                const taskId = options.data?.taskId
                if (taskId) navigator.serviceWorker?.dispatchEvent(new MessageEvent("message", { data: { type: "rove.openTask", taskId } }))
                notice.close()
              }
            }
          }

          const clip = navigator.clipboard
          if (clip) Object.assign(clip, {
            readText: () => call("clipboard.readText"),
            writeText: (text) => call("clipboard.write", [{ type: "text/plain", text: String(text) }]),
            read: async () => {
              const types = Object.entries(await call("clipboard.read"))
              if (!types.length) return []
              return [new ClipboardItem(Object.fromEntries(types.map(([t, b]) => [t, new Blob([bytes(b)], { type: t })])))]
            },
            write: async (items) => {
              const out = []
              for (const item of items) for (const type of item.types) {
                const blob = await item.getType(type)
                out.push(type.startsWith("text/") ? { type, text: await blob.text() } : { type, data: await base64(blob) })
              }
              await call("clipboard.write", out)
            },
          })

          addEventListener("mousedown", (e) => {
            if (e.button !== 0 || e.clientY >= 34 || document.documentElement.dataset.shell !== "mac-inset") return
            if (!document.querySelector(".app")) return
            if (e.target.closest?.('button, a, input, select, textarea, [role="button"], [contenteditable]')) return
            send(e.detail === 2 ? "window.zoom" : "window.drag")
          }, true)
        })()
        """
    }
}
