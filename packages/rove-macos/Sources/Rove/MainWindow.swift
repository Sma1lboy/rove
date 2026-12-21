import AppKit
import RoveKit

final class MainWindow: NSWindowController, NSWindowDelegate, NSToolbarDelegate, NSMenuItemValidation, NSToolbarItemValidation {
    private let store: DaemonStore
    private let sidebar = Sidebar()
    private let pane = TerminalPane()
    private let welcome = Welcome()
    private let middle = NSViewController()
    private let split = NSSplitViewController()
    private let tabPicker = NSSegmentedControl()
    /// Which tab each session was last left on.
    private var lastTab: [String: String] = [:]
    /// Opened before its row arrived, as right after New Session.
    private var expected: String?
    private var launched = false
    private(set) var current: String?

    private var session: Session? { store.sessions.first { $0.id == current } }

    init(store: DaemonStore) {
        self.store = store
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 720),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                              backing: .buffered, defer: true)
        super.init(window: window)
        window.title = "Rove"
        window.minSize = NSSize(width: 640, height: 400)
        window.toolbarStyle = .unified
        window.tabbingMode = .disallowed
        window.isReleasedWhenClosed = false
        window.delegate = self
        middle.view = NSView()
        for child in [pane, welcome] as [NSViewController] {
            middle.addChild(child)
            child.view.frame = middle.view.bounds
            child.view.autoresizingMask = [.width, .height]
            middle.view.addSubview(child.view)
        }
        let left = NSSplitViewItem(sidebarWithViewController: sidebar)
        left.minimumThickness = 240
        left.preferredThicknessFraction = 0.25
        left.maximumThickness = 420
        let right = NSSplitViewItem(viewController: middle)
        right.minimumThickness = 360
        split.addSplitViewItem(left)
        split.addSplitViewItem(right)
        split.splitView.autosaveName = "main"
        window.contentViewController = split
        window.setContentSize(NSSize(width: 1120, height: 720))
        window.center()
        window.setFrameAutosaveName("main")
        tabPicker.segmentStyle = .automatic
        tabPicker.trackingMode = .selectOne
        tabPicker.segmentCount = 1
        tabPicker.target = self
        tabPicker.action = #selector(pickedTab)
        let toolbar = NSToolbar(identifier: "main")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        window.toolbar = toolbar

        sidebar.onOpen = { [weak self] id, focus in
            self?.open(id)
            if focus { self?.pane.focus() }
        }
        sidebar.onNew = { [weak self] in self?.compose(repo: $0) }
        welcome.onNew = { [weak self] in self?.newSession() }
        welcome.onAgain = { [weak store] in store?.startAgain() }
        welcome.onInstalled = { [weak store] in store?.connect() }
        pane.onReopen = { [weak self] in self?.reopen($0) }
        pane.onReturnKey = { [weak self] target in
            guard self?.session?.tabStatus[target.tab]?.kind == .needsInput else { return }
            self?.store.answered(task: target.task, tab: target.tab)
        }
        refresh()
    }

    required init?(coder: NSCoder) { fatalError() }

    // MARK: State

    /// Everything on screen follows from the store and `current`.
    func refresh() {
        let sessions = store.sessions
        sidebar.show(sessions, known: store.phase == .online || !sessions.isEmpty)
        if let expected, sessions.contains(where: { $0.id == expected }) {
            self.expected = nil
            sidebar.reveal(expected)
            open(expected)
            pane.focus()
        }
        if session == nil, expected == nil, store.phase == .online {
            current = nil
            let shown = SessionList.build(sessions).flatMap { $0.roots.flatMap(\.flattened) }
            let last = UserDefaults.standard.string(forKey: "session")
            if let next = shown.first(where: { $0.id == last }) ?? shown.first {
                open(next.id)
                if !sidebar.hasFocus || !launched { pane.focus() }
                launched = true
            } else { pane.show(nil) }
        }
        header()
        let busy = session != nil
        pane.view.isHidden = !busy
        welcome.view.isHidden = busy
        if !busy { welcome.show(store.phase) }
        guard let session, let tab = pane.target?.tab else { return }
        if !session.tabs.contains(where: { $0.id == tab }) { open(session.id) } else if session.tabStatus[tab]?.alive == true { pane.processAppeared() }
    }

    private func header() {
        guard let window else { return }
        guard let session else {
            window.title = "Rove"
            window.subtitle = ""
            tabPicker.isHidden = true
            return
        }
        window.title = session.label
        pane.terminal.setAccessibilityLabel(session.label)
        let workspace = session.ungrouped ? L("rail.ungrouped") : (session.repo as NSString).lastPathComponent
        window.subtitle = [workspace, session.branch == session.label ? "" : session.branch].filter { !$0.isEmpty }.joined(separator: " · ")
        let tabs = session.tabs
        tabPicker.segmentCount = tabs.count
        for (index, tab) in tabs.enumerated() {
            tabPicker.setLabel(name(tab, index), forSegment: index)
            tabPicker.setSelected(tab.id == pane.target?.tab, forSegment: index)
        }
        tabPicker.isHidden = tabs.count < 2
    }

    private func name(_ tab: Tab, _ index: Int) -> String { tab.title ?? L("menu.tab", String(index + 1)) }

    func open(_ id: String, tab: String? = nil) {
        guard let session = store.sessions.first(where: { $0.id == id }) else { return expected = id }
        current = id
        UserDefaults.standard.set(id, forKey: "session")
        let wanted = tab ?? lastTab[id]
        let chosen = session.tabs.first { $0.id == wanted } ?? session.tabs.first
        lastTab[id] = chosen?.id
        // A session with no tab left still has its place; tab-1 is where its engine would start.
        let target = PtyLink.Target(task: id, tab: chosen?.id ?? "tab-1", cwd: session.worktree.isEmpty ? session.repo : session.worktree)
        if target != pane.target { pane.show(target) }
        sidebar.select(id)
        header()
        pane.view.isHidden = false
        welcome.view.isHidden = true
        tellViewing()
    }

    func reveal(_ id: String) {
        sidebar.reveal(id)
        open(id)
        pane.focus()
    }

    /// Only a window someone is looking at counts as seen.
    private func tellViewing() {
        let looking = window?.isKeyWindow == true
        store.setViewing(task: looking ? current : nil, tab: looking ? pane.target?.tab : nil)
    }

    func windowDidBecomeKey(_ notification: Notification) { tellViewing() }
    func windowDidResignKey(_ notification: Notification) { tellViewing() }

    // MARK: Actions

    private func run(_ work: @escaping () async throws -> Void) {
        Task {
            do { try await work() } catch {
                guard let window else { return }
                let alert = NSAlert()
                alert.messageText = error.localizedDescription
                alert.addButton(withTitle: L("error.ok"))
                _ = await alert.beginSheetModal(for: window)
            }
        }
    }

    private func reopen(_ target: PtyLink.Target) {
        Task {
            do {
                // A session whose tabs are all closed has nothing to revive, only an engine to start.
                let none = store.sessions.first { $0.id == target.task }?.tabs.isEmpty ?? false
                if none { _ = try await store.invoke("tab-new", ["task-id": target.task, "kind": "engine"]) } else {
                    _ = try await store.invoke("tab-revive", ["task-id": target.task, "tab": target.tab])
                }
                if pane.target == target {
                    pane.processAppeared()
                    pane.focus()
                }
            } catch {
                if pane.target == target { pane.say(error.localizedDescription) }
            }
        }
    }

    private func compose(repo: String?) {
        guard store.phase == .online, split.presentedViewControllers?.isEmpty ?? true else { return }
        if window?.isVisible == false { showWindow(nil) }
        split.presentAsSheet(NewSession(store: store, repo: repo) { [weak self] id in
            self?.expected = id
            self?.refresh()
        })
    }

    @objc func newSession() { compose(repo: session.flatMap { $0.ungrouped ? nil : $0.repo }) }

    @objc func newSessionHere() {
        guard let current else { return newSession() }
        run { [self] in
            let made = try await store.invoke("tab-new", ["task-id": current, "kind": "engine", "latest": true])
            expected = made["childTaskId"] as? String ?? current
            refresh()
        }
    }

    @objc func closeTab() {
        guard let session, let target = pane.target, let index = session.tabs.firstIndex(where: { $0.id == target.tab }) else { return }
        let close = { [self] in run { _ = try await self.store.invoke("tab-close", ["task-id": target.task, "tab": target.tab]) } }
        guard session.tabStatus[target.tab]?.alive == true, let window else { return close() }
        let alert = NSAlert()
        alert.messageText = L("close.title", session.tabs.count > 1 ? name(session.tabs[index], index) : session.label)
        alert.informativeText = L("close.body")
        alert.addButton(withTitle: L("close.ok"))
        alert.addButton(withTitle: L("new.cancel"))
        alert.beginSheetModal(for: window) { if $0 == .alertFirstButtonReturn { close() } }
    }

    @objc func toggleSidebar(_ sender: Any?) { split.toggleSidebar(sender) }

    @objc func findSession() {
        split.splitViewItems[0].isCollapsed = false
        sidebar.focusSearch()
    }

    @objc func nextNeeding() {
        if let next = SessionList.nextNeedingPerson(SessionList.build(store.sessions), after: current) { reveal(next.id) }
    }

    @objc func otherPane() {
        if sidebar.hasFocus { pane.focus() } else {
            split.splitViewItems[0].isCollapsed = false
            sidebar.focusList()
        }
    }

    @objc func resetTerminal() { pane.show(pane.target) }
    @objc func actualSize() { pane.perform("reset_font_size") }
    @objc func zoomIn() { pane.perform("increase_font_size:1") }
    @objc func zoomOut() { pane.perform("decrease_font_size:1") }
    @objc func nextTab() { step(1) }
    @objc func previousTab() { step(-1) }
    @objc func numberedTab(_ sender: NSMenuItem) { pick(sender.tag - 1) }
    @objc private func pickedTab() { pick(tabPicker.selectedSegment) }

    private func step(_ by: Int) {
        guard let tabs = session?.tabs, let at = tabs.firstIndex(where: { $0.id == pane.target?.tab }) else { return }
        pick((at + by + tabs.count) % tabs.count)
    }

    private func pick(_ index: Int) {
        guard let session, session.tabs.indices.contains(index) else { return }
        open(session.id, tab: session.tabs[index].id)
        pane.focus()
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool { allows(item.action, item.tag) }
    func validateToolbarItem(_ item: NSToolbarItem) -> Bool { allows(item.action, 0) }

    private func allows(_ action: Selector?, _ tag: Int) -> Bool {
        let tabs = session?.tabs.count ?? 0
        switch action {
        case #selector(newSession): return store.phase == .online
        case #selector(newSessionHere): return store.phase == .online && session != nil
        case #selector(closeTab): return tabs > 0
        case #selector(nextTab), #selector(previousTab): return tabs > 1
        case #selector(numberedTab(_:)): return tag <= tabs
        case #selector(nextNeeding): return store.sessions.contains { $0.id != current && !$0.hidden && $0.status.needsPerson }
        case #selector(resetTerminal), #selector(actualSize), #selector(zoomIn), #selector(zoomOut): return session != nil
        default: return true
        }
    }

    // MARK: Toolbar

    private static let new = NSToolbarItem.Identifier("new"), tabs = NSToolbarItem.Identifier("tabs")

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [.toggleSidebar, .flexibleSpace, Self.new, .sidebarTrackingSeparator, .flexibleSpace, Self.tabs]
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] { toolbarDefaultItemIdentifiers(toolbar) }

    func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier id: NSToolbarItem.Identifier, willBeInsertedIntoToolbar: Bool) -> NSToolbarItem? {
        let item = NSToolbarItem(itemIdentifier: id)
        switch id {
        case Self.new:
            item.image = NSImage(systemSymbolName: "square.and.pencil", accessibilityDescription: L("new.title"))
            item.isBordered = true
            item.label = L("new.title")
            item.toolTip = L("new.title") + "  ⌘N"
            item.target = self
            item.action = #selector(newSession)
        case Self.tabs:
            item.view = tabPicker
            tabPicker.isHidden = (session?.tabs.count ?? 0) < 2
        default: return nil
        }
        return item
    }
}
