import AppKit
import WebKit

enum Chords {
    private static let mods: [String: NSEvent.ModifierFlags] = ["cmd": .command, "ctrl": .control, "alt": .option, "shift": .shift]
    private static let named: [String: Int] = [
        "return": 0x0D, "space": 0x20, "escape": 0x1B, "tab": 0x09, "up": NSUpArrowFunctionKey,
        "down": NSDownArrowFunctionKey, "left": NSLeftArrowFunctionKey, "right": NSRightArrowFunctionKey,
        "pageup": NSPageUpFunctionKey, "pagedown": NSPageDownFunctionKey,
    ]
    private static let keyNames: [UInt16: String] = [
        36: "return", 76: "return", 49: "space", 53: "escape", 48: "tab", 51: "backspace", 117: "delete",
        126: "up", 125: "down", 123: "left", 124: "right", 116: "pageup", 121: "pagedown", 115: "home", 119: "end",
        122: "f1", 120: "f2", 99: "f3", 118: "f4", 96: "f5", 97: "f6", 98: "f7", 100: "f8", 101: "f9", 109: "f10",
        103: "f11", 111: "f12",
    ]

    static func keyEquivalent(_ chord: String?) -> (String, NSEvent.ModifierFlags)? {
        var parts = (chord ?? "").split(separator: "+", omittingEmptySubsequences: false).map(String.init)
        guard let key = parts.popLast(), !key.isEmpty else { return nil }
        var flags: NSEvent.ModifierFlags = []
        for part in parts {
            guard let flag = mods[part] else { return nil }
            flags.insert(flag)
        }
        let fn = key.range(of: #"^f\d{1,2}$"#, options: .regularExpression) != nil
        guard parts.contains(where: { $0 != "shift" }) || fn else { return nil }
        if let code = named[key] { return (String(Character(UnicodeScalar(code)!)), flags) }
        if fn, let n = Int(key.dropFirst()), (1...35).contains(n) {
            return (String(Character(UnicodeScalar(NSF1FunctionKey + n - 1)!)), flags)
        }
        guard key.range(of: #"^[a-z0-9,./\\\[\]=;'`-]$"#, options: .regularExpression) != nil else { return nil }
        return (key, flags)
    }

    static func chord(_ event: NSEvent) -> String {
        let flags = event.modifierFlags
        let name = keyNames[event.keyCode] ?? (event.charactersIgnoringModifiers ?? "").lowercased()
        let held = [(NSEvent.ModifierFlags.control, "ctrl"), (.command, "cmd"), (.option, "alt"), (.shift, "shift")]
            .filter { flags.contains($0.0) }.map(\.1)
        return (held + [name]).joined(separator: "+")
    }

    static func selfTest() {
        precondition(keyEquivalent("cmd+shift+k")! == ("k", [.command, .shift]))
        precondition(keyEquivalent("ctrl+tab")! == ("\t", [.control]))
        precondition(keyEquivalent("f5")!.0 == String(Character(UnicodeScalar(NSF5FunctionKey)!)))
        precondition(keyEquivalent("shift+k") == nil)
        precondition(keyEquivalent("k") == nil)
        precondition(keyEquivalent("cmd+hyper+k") == nil)
        precondition(keyEquivalent("cmd+") == nil)
        print("menu chords ok")
    }
}

private final class Action: NSObject {
    let fn: () -> Void
    init(_ fn: @escaping () -> Void) { self.fn = fn }
    @objc func fire() { fn() }
}

final class Menus {
    private(set) var pageChords: Set<String> = []
    var keys: [String: String] = [:] {
        didSet {
            pageChords = Set(keys.values)
            build()
        }
    }
    private var zoomLevel = 0.0
    private var web: WKWebView? { AppDelegate.shared.main?.web }

    func pageOwns(_ event: NSEvent) -> Bool { pageChords.contains(Chords.chord(event)) }

    private func item(_ title: String, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command,
                      _ fn: @escaping () -> Void) -> NSMenuItem {
        let action = Action(fn)
        let item = NSMenuItem(title: title, action: #selector(Action.fire), keyEquivalent: key)
        item.keyEquivalentModifierMask = mods
        item.target = action
        item.representedObject = action
        return item
    }

    private func role(_ title: String, _ selector: Selector, _ key: String = "",
                      _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: selector, keyEquivalent: key)
        item.keyEquivalentModifierMask = mods
        return item
    }

    func command(_ title: String, _ id: String) -> NSMenuItem {
        let item = item(title) { AppDelegate.shared.runCommand(id) }
        if let (key, mods) = Chords.keyEquivalent(keys[id]) {
            item.keyEquivalent = key
            item.keyEquivalentModifierMask = mods
        }
        return item
    }

    private func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
        let menu = NSMenu(title: title)
        for item in items { menu.addItem(item) }
        let top = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        top.submenu = menu
        return top
    }

    private func zoom(_ step: Double) {
        zoomLevel = step == 0 ? 0 : zoomLevel + step * 0.5
        web?.pageZoom = pow(1.2, zoomLevel)
    }

    private func toggleInspector() {
        guard let inspector = web?.value(forKey: "_inspector") as? NSObject else { return }
        let visible = inspector.responds(to: Selector(("isVisible"))) && (inspector.value(forKey: "isVisible") as? Bool ?? false)
        let selector = Selector(visible ? "close" : "show")
        if inspector.responds(to: selector) { inspector.perform(selector) }
    }

    func build() {
        let services = NSMenu(title: "Services")
        NSApp.servicesMenu = services
        let servicesItem = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        servicesItem.submenu = services
        let app = menu(appName, [
            role("About \(appName)", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            item("Check for Updates…", "", .command) { AppDelegate.shared.checkForUpdate() },
            .separator(),
            command("Settings…", "settings.open"),
            item("Set Rove program…") { if chooseRove() != nil { relaunch() } },
            .separator(),
            servicesItem,
            .separator(),
            role("Hide \(appName)", #selector(NSApplication.hide(_:)), "h"),
            role("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            role("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            .separator(),
            role("Quit \(appName)", #selector(NSApplication.terminate(_:)), "q"),
        ])
        let file = menu("File", [
            command("New Session", "task.new.global"),
            command("New Session Here", "chat.tab.new"),
            .separator(),
            command("Close Tab", "chat.tab.close"),
            role("Close Window", #selector(NSWindow.performClose(_:)), "w", [.command, .shift]),
        ])
        let edit = menu("Edit", [
            role("Undo", Selector(("undo:")), "z"),
            role("Redo", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            role("Cut", #selector(NSText.cut(_:)), "x"),
            role("Copy", #selector(NSText.copy(_:)), "c"),
            role("Paste", #selector(NSText.paste(_:)), "v"),
            role("Select All", #selector(NSText.selectAll(_:)), "a"),
            .separator(),
            command("Find Session…", "sidebar.search.enter"),
        ])
        let hiddenZoom = item("Zoom In", "=") { self.zoom(1) }
        hiddenZoom.isHidden = true
        hiddenZoom.allowsKeyEquivalentWhenHidden = true
        let view = menu("View", [
            command("Search Commands…", "palette.open"),
            command("Show or Hide Files", "workspace.filesToggle"),
            command("Split Right", "workspace.split.right"),
            command("Split Down", "workspace.split.down"),
            .separator(),
            item("Reload", "r") { self.web?.reload() },
            item("Force Reload", "r", [.command, .shift]) { self.web?.reloadFromOrigin() },
            item("Toggle Developer Tools", "i", [.command, .option]) { self.toggleInspector() },
            .separator(),
            item("Actual Size", "0") { self.zoom(0) },
            item("Zoom In", "+") { self.zoom(1) },
            hiddenZoom,
            item("Zoom Out", "-") { self.zoom(-1) },
            .separator(),
            role("Toggle Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        let go = menu("Go", [
            command("Inbox", "inbox.show"),
            command("Routines", "automations.open"),
            command("Next Session That Needs You", "attention.next"),
        ])
        let window = menu("Window", [
            role("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            role("Zoom", #selector(NSWindow.performZoom(_:))),
            .separator(),
            command("Show Previous Tab", "chat.tab.cycle-prev"),
            command("Show Next Tab", "chat.tab.cycle-next"),
            .separator(),
            role("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
        ])
        let help = menu("Help", [
            command("Keyboard Shortcuts", "help.open"),
            item("Docs and shortcuts") { openExternal(URL(string: "https://docs.rove.run")!) },
            item("Open in the browser") { AppDelegate.shared.openInBrowser() },
            item("Show log file") { NSWorkspace.shared.activateFileViewerSelecting([Paths.logFile]) },
            item("Export diagnostics…") { AppDelegate.shared.exportDiagnostics() },
        ])
        let bar = NSMenu()
        for top in [app, file, edit, view, go, window, help] { bar.addItem(top) }
        NSApp.mainMenu = bar
        NSApp.windowsMenu = window.submenu
        NSApp.helpMenu = help.submenu
    }
}

final class RoveApp: NSApplication {
    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown, let main = AppDelegate.shared.main, event.window === main.window,
           main.window.firstResponder === main.web || (main.window.firstResponder as? NSView)?.isDescendant(of: main.web) == true,
           AppDelegate.shared.menus.pageOwns(event) {
            return main.window.sendEvent(event)
        }
        super.sendEvent(event)
    }
}
