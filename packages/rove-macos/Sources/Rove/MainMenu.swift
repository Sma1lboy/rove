import AppKit

/// The menu bar. Chords are Rove Desktop's (rove-client mac-desktop-keys.ts); none is new here.
enum MainMenu {
    static func build(for window: MainWindow) -> NSMenu {
        let bar = NSMenu()
        func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let menu = NSMenu(title: title)
            for item in items { menu.addItem(item) }
            let holder = NSMenuItem()
            holder.submenu = menu
            bar.addItem(holder)
            return menu
        }
        func item(_ key: String, _ action: Selector, _ chord: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let item = NSMenuItem(title: L(key), action: action, keyEquivalent: chord)
            item.keyEquivalentModifierMask = mods
            // Named outright, so New Session still works with the window closed. The rest finds the focused view.
            if window.responds(to: action) { item.target = window }
            return item
        }
        func hidden(_ item: NSMenuItem) -> NSMenuItem {
            item.isHidden = true
            item.allowsKeyEquivalentWhenHidden = true
            return item
        }
        func arrow(_ key: Int) -> String { String(UnicodeScalar(key)!) }
        let line = NSMenuItem.separator

        let services = NSMenuItem(title: L("app.services"), action: nil, keyEquivalent: "")
        services.submenu = NSMenu()
        NSApp.servicesMenu = services.submenu
        _ = menu("Rove", [
            item("app.about", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), line(),
            item("app.setProgram", #selector(AppDelegate.setProgram)), line(), services, line(),
            item("app.hide", #selector(NSApplication.hide(_:)), "h"),
            item("app.hideOthers", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("app.showAll", #selector(NSApplication.unhideAllApplications(_:))), line(),
            item("app.quit", #selector(NSApplication.terminate(_:)), "q"),
        ])
        _ = menu(L("menu.file"), [
            item("menu.newSession", #selector(MainWindow.newSession), "n"),
            item("menu.newSessionHere", #selector(MainWindow.newSessionHere), "t"), line(),
            item("menu.closeTab", #selector(MainWindow.closeTab), "w"),
            item("menu.closeWindow", #selector(NSWindow.performClose(_:)), "w", [.command, .shift]),
        ])
        _ = menu(L("menu.edit"), [
            item("menu.undo", Selector(("undo:")), "z"), item("menu.redo", Selector(("redo:")), "z", [.command, .shift]), line(),
            item("menu.cut", #selector(NSText.cut(_:)), "x"), item("menu.copy", #selector(NSText.copy(_:)), "c"),
            item("menu.paste", #selector(NSText.paste(_:)), "v"), item("menu.selectAll", #selector(NSText.selectAll(_:)), "a"), line(),
            item("menu.find", #selector(MainWindow.findSession), "f"),
        ])
        _ = menu(L("menu.view"), [
            item("menu.sidebar", #selector(MainWindow.toggleSidebar(_:))), line(),
            item("menu.resetTerminal", #selector(MainWindow.resetTerminal), "r", [.command, .option]), line(),
            item("menu.actualSize", #selector(MainWindow.actualSize), "0"), item("menu.zoomIn", #selector(MainWindow.zoomIn), "+"),
            hidden(item("menu.zoomIn", #selector(MainWindow.zoomIn), "=")), item("menu.zoomOut", #selector(MainWindow.zoomOut), "-"), line(),
            item("menu.fullScreen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        _ = menu(L("menu.go"), [
            item("menu.nextNeeding", #selector(MainWindow.nextNeeding), "j"), line(),
            item("menu.nextPane", #selector(MainWindow.otherPane), arrow(NSRightArrowFunctionKey), [.command, .option]),
            item("menu.previousPane", #selector(MainWindow.otherPane), arrow(NSLeftArrowFunctionKey), [.command, .option]),
        ])
        let tabs = (1 ... 9).map { number in
            let tab = hidden(NSMenuItem(title: L("menu.tab", String(number)), action: #selector(MainWindow.numberedTab(_:)), keyEquivalent: String(number)))
            tab.tag = number
            tab.target = window
            return tab
        }
        NSApp.windowsMenu = menu(L("menu.window"), [
            item("menu.minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("menu.zoom", #selector(NSWindow.performZoom(_:))), line(),
            item("menu.previousTab", #selector(MainWindow.previousTab), "["), item("menu.nextTab", #selector(MainWindow.nextTab), "]"),
            hidden(item("menu.nextTab", #selector(MainWindow.nextTab), "\t", .control)),
            hidden(item("menu.previousTab", #selector(MainWindow.previousTab), "\u{19}", [.control, .shift])),
        ] + tabs + [line(), item("menu.front", #selector(NSApplication.arrangeInFront(_:)))])
        return bar
    }
}
