import AppKit
import RoveKit

/// The left column: sessions under their workspace, with search on top.
final class Sidebar: NSViewController, NSOutlineViewDataSource, NSOutlineViewDelegate, NSSearchFieldDelegate {
    var onOpen: (_ session: String, _ focus: Bool) -> Void = { _, _ in }
    var onNew: (_ repo: String?) -> Void = { _ in }

    /// Rows keep their identity across updates, which is what keeps selection and folding still.
    private final class Row {
        let id: String
        var workspace: Workspace?
        var session: Session?
        var status = RowStatus()
        var children: [Row] = []
        init(_ id: String) { self.id = id }
    }

    private let search = NSSearchField()
    private let outline = Outline()
    private let empty = NSTextField(wrappingLabelWithString: "")
    private var sessions: [Session] = []
    private var known = false
    private var rows: [String: Row] = [:]
    private var roots: [Row] = []
    private var folds = UserDefaults.standard.dictionary(forKey: "folds") as? [String: Bool] ?? [:]
    private var applying = false
    private var pending: DispatchWorkItem?
    private(set) var current: String?

    private var query: String { search.stringValue.trimmingCharacters(in: .whitespaces) }

    override func loadView() {
        search.placeholderString = L("rail.search")
        search.delegate = self
        search.sendsSearchStringImmediately = true
        let column = NSTableColumn(identifier: .init("session"))
        outline.addTableColumn(column)
        outline.outlineTableColumn = column
        outline.headerView = nil
        outline.style = .sourceList
        outline.rowSizeStyle = .custom
        outline.floatsGroupRows = false
        outline.indentationPerLevel = 12
        outline.dataSource = self
        outline.delegate = self
        outline.setAccessibilityLabel(L("rail.search"))
        outline.onReturn = { [weak self] in self?.openSelected(focus: true) }
        outline.onSlash = { [weak self] in self?.focusSearch() }
        outline.target = self
        outline.action = #selector(clicked)
        outline.doubleAction = #selector(doubleClicked)
        let scroll = NSScrollView()
        scroll.documentView = outline
        scroll.hasVerticalScroller = true
        scroll.drawsBackground = false
        empty.textColor = .secondaryLabelColor
        empty.alignment = .center
        let root = NSView()
        for view in [search, scroll, empty] {
            view.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(view)
        }
        NSLayoutConstraint.activate([
            search.topAnchor.constraint(equalTo: root.safeAreaLayoutGuide.topAnchor, constant: 4),
            search.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 12),
            search.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -12),
            scroll.topAnchor.constraint(equalTo: search.bottomAnchor, constant: 8),
            scroll.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            scroll.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            empty.topAnchor.constraint(equalTo: scroll.topAnchor, constant: 24),
            empty.leadingAnchor.constraint(equalTo: search.leadingAnchor),
            empty.trailingAnchor.constraint(equalTo: search.trailingAnchor),
        ])
        view = root
    }

    // MARK: Data

    /// `known` = the list is the daemon's, so an empty one means there are none.
    func show(_ sessions: [Session], known: Bool) {
        self.sessions = sessions
        self.known = known
        rebuild()
    }

    private func rebuild() {
        let list = SessionList.build(sessions, query: query)
        var kept: [String: Row] = [:]
        var changed: [Row] = []
        func row(_ id: String) -> Row {
            let row = rows[id] ?? Row(id)
            kept[id] = row
            return row
        }
        func fill(_ node: SessionNode) -> Row {
            let row = row(node.session.id)
            let status = RowStatus.mostUrgent(node.flattened.map(\.status))
            if row.session != node.session || row.status != status { changed.append(row) }
            row.session = node.session
            row.status = status
            row.children = node.children.map(fill)
            return row
        }
        let shape = outlineShape(roots)
        roots = list.map { workspace in
            let row = row("workspace " + workspace.key)
            if row.workspace?.name != workspace.name { changed.append(row) }
            row.workspace = workspace
            row.children = workspace.roots.map(fill)
            return row
        }
        rows = kept
        empty.stringValue = !list.isEmpty || !known ? "" : query.isEmpty ? L("rail.none") : L("rail.noHit", query)
        applying = true
        if shape != outlineShape(roots) {
            outline.reloadData()
            unfold(roots)
        } else {
            for row in changed { outline.reloadItem(row) }
        }
        applying = false
        select(current)
    }

    private func outlineShape(_ rows: [Row]) -> [String] {
        rows.flatMap { ["(", $0.id] + outlineShape($0.children) + [")"] }
    }

    private func unfold(_ rows: [Row]) {
        for row in rows where !row.children.isEmpty {
            let folded = query.isEmpty && (folds[row.id] ?? (row.session != nil && row.children.count > SessionList.autoFoldChildren))
            if !folded { outline.expandItem(row) }
            unfold(row.children)
        }
    }

    /// Marks the session on screen without opening it again.
    func select(_ id: String?) {
        current = id
        applying = true
        defer { applying = false }
        let index = id.flatMap { rows[$0] }.map { outline.row(forItem: $0) } ?? -1
        guard index != outline.selectedRow else { return }
        if index < 0 { outline.deselectAll(nil) } else {
            outline.selectRowIndexes([index], byExtendingSelection: false)
            outline.scrollRowToVisible(index)
        }
    }

    func reveal(_ id: String) {
        guard let row = rows[id] else { return }
        var at = outline.parent(forItem: row)
        var parents: [Any] = []
        while let item = at {
            parents.append(item)
            at = outline.parent(forItem: item)
        }
        // A folded parent's children have no row yet, so walk down from the workspace.
        if parents.isEmpty { for root in roots where contains(root, id) { open(root, to: id) } }
        for item in parents.reversed() { outline.expandItem(item) }
    }

    private func contains(_ row: Row, _ id: String) -> Bool { row.id == id || row.children.contains { contains($0, id) } }

    private func open(_ row: Row, to id: String) {
        guard row.id != id else { return }
        outline.expandItem(row)
        for child in row.children where contains(child, id) { open(child, to: id) }
    }

    // MARK: Moving

    func focusSearch() { view.window?.makeFirstResponder(search) }
    func focusList() { view.window?.makeFirstResponder(outline) }
    var hasFocus: Bool { view.window?.firstResponder === outline || search.currentEditor() != nil }

    @objc private func clicked() {
        guard let row = outline.item(atRow: outline.clickedRow) as? Row else { return }
        if row.session == nil { toggle(row) } else { openSelected(focus: false) }
    }

    @objc private func doubleClicked() { openSelected(focus: true) }

    private func toggle(_ row: Row) {
        if outline.isItemExpanded(row) { outline.animator().collapseItem(row) } else { outline.animator().expandItem(row) }
    }

    private func openSelected(focus: Bool) {
        pending?.cancel()
        guard let session = (outline.item(atRow: outline.selectedRow) as? Row)?.session else { return }
        current = session.id
        onOpen(session.id, focus)
    }

    func outlineViewSelectionDidChange(_ notification: Notification) {
        guard !applying else { return }
        pending?.cancel()
        // Holding an arrow key passes over sessions without opening each one.
        let work = DispatchWorkItem { [weak self] in self?.openSelected(focus: false) }
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12, execute: work)
    }

    func controlTextDidChange(_ notification: Notification) { rebuild() }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
        switch selector {
        case #selector(moveDown(_:)):
            focusList()
            if outline.selectedRow < 0 { selectFirst() }
        case #selector(insertNewline(_:)):
            if !query.isEmpty || outline.selectedRow < 0 { selectFirst() }
            openSelected(focus: true)
            search.stringValue = ""
            rebuild()
        default: return false
        }
        return true
    }

    private func selectFirst() {
        guard let first = (0 ..< outline.numberOfRows).first(where: { (outline.item(atRow: $0) as? Row)?.session != nil }) else { return }
        outline.selectRowIndexes([first], byExtendingSelection: false)
    }

    // MARK: Outline

    func outlineView(_ view: NSOutlineView, numberOfChildrenOfItem item: Any?) -> Int { (item as? Row)?.children.count ?? roots.count }
    func outlineView(_ view: NSOutlineView, child index: Int, ofItem item: Any?) -> Any { (item as? Row)?.children[index] ?? roots[index] }
    func outlineView(_ view: NSOutlineView, isItemExpandable item: Any) -> Bool { !(item as! Row).children.isEmpty }
    func outlineView(_ view: NSOutlineView, isGroupItem item: Any) -> Bool { (item as! Row).session == nil }
    func outlineView(_ view: NSOutlineView, shouldSelectItem item: Any) -> Bool { (item as! Row).session != nil }
    func outlineView(_ view: NSOutlineView, heightOfRowByItem item: Any) -> CGFloat { 28 }

    func outlineViewItemDidExpand(_ notification: Notification) { folded(notification, false) }
    func outlineViewItemDidCollapse(_ notification: Notification) { folded(notification, true) }

    private func folded(_ notification: Notification, _ value: Bool) {
        guard let row = notification.userInfo?["NSObject"] as? Row else { return }
        // A folded parent speaks for its children, an open one for itself.
        if row.session != nil { outline.reloadItem(row) }
        guard !applying, query.isEmpty else { return }
        folds[row.id] = value
        UserDefaults.standard.set(folds, forKey: "folds")
    }

    func outlineView(_ outlineView: NSOutlineView, viewFor column: NSTableColumn?, item: Any) -> NSView? {
        let row = item as! Row
        if let workspace = row.workspace, row.session == nil {
            let cell = outlineView.makeView(withIdentifier: WorkspaceCell.id, owner: nil) as? WorkspaceCell ?? WorkspaceCell()
            cell.show(workspace) { [weak self] in self?.onNew(workspace.repo) }
            return cell
        }
        let cell = outlineView.makeView(withIdentifier: SessionCell.id, owner: nil) as? SessionCell ?? SessionCell()
        let folded = !row.children.isEmpty && !outlineView.isItemExpanded(row)
        if let session = row.session { cell.show(session, folded ? row.status : session.status) }
        return cell
    }
}

final class Outline: NSOutlineView {
    var onReturn: () -> Void = {}
    var onSlash: () -> Void = {}

    override func keyDown(with event: NSEvent) {
        switch event.charactersIgnoringModifiers {
        case "\r": onReturn()
        case "/": onSlash()
        default: super.keyDown(with: event)
        }
    }
}

private final class SessionCell: NSTableCellView {
    static let id = NSUserInterfaceItemIdentifier("SessionCell")
    private let dots = DotsView()
    private let title = NSTextField(labelWithString: "")
    private let word = NSTextField(labelWithString: "")
    private var tint = NSColor.secondaryLabelColor

    init() {
        super.init(frame: .zero)
        identifier = Self.id
        title.lineBreakMode = .byTruncatingTail
        title.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        word.font = .systemFont(ofSize: 11)
        word.lineBreakMode = .byTruncatingTail
        word.setContentCompressionResistancePriority(.init(300), for: .horizontal)
        word.setContentHuggingPriority(.required, for: .horizontal)
        let stack = NSStackView(views: [dots, title, NSView(), word])
        stack.spacing = 8
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        textField = title
        // The word may take what the name does not need, and at most a little under half of the row.
        let share = word.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, multiplier: 0.42)
        NSLayoutConstraint.activate([
            share,
            stack.leadingAnchor.constraint(equalTo: leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -4),
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) { fatalError() }

    func show(_ session: Session, _ status: RowStatus) {
        let wants = status.needsPerson || status.kind == .unseen
        dots.look = status.look
        title.stringValue = session.label
        title.font = .systemFont(ofSize: 13, weight: wants ? .semibold : .regular)
        // Working and idle are plain from the dots; a word is for a row that wants you.
        word.stringValue = wants || status.reason == "deleting" ? status.word.map { L($0) } ?? "" : ""
        tint = wants ? Theme.color(status.look) : .secondaryLabelColor
        word.textColor = backgroundStyle == .emphasized ? .alternateSelectedControlTextColor : tint
        toolTip = [session.label, session.branch, session.worktree].filter { !$0.isEmpty }.joined(separator: "\n")
        setAccessibilityLabel([session.label, L(status.word ?? "state.idle")].joined(separator: ", "))
    }

    override var backgroundStyle: NSView.BackgroundStyle {
        didSet { word.textColor = backgroundStyle == .emphasized ? .alternateSelectedControlTextColor : tint }
    }
}

private final class WorkspaceCell: NSTableCellView {
    static let id = NSUserInterfaceItemIdentifier("WorkspaceCell")
    private let title = NSTextField(labelWithString: "")
    private let add = NSButton()
    private var onAdd: () -> Void = {}

    init() {
        super.init(frame: .zero)
        identifier = Self.id
        title.font = .systemFont(ofSize: 11, weight: .semibold)
        title.textColor = .secondaryLabelColor
        title.lineBreakMode = .byTruncatingMiddle
        title.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        add.isBordered = false
        add.image = NSImage(systemSymbolName: "plus", accessibilityDescription: nil)
        add.contentTintColor = .secondaryLabelColor
        add.target = self
        add.action = #selector(tapped)
        let stack = NSStackView(views: [title, NSView(), add])
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -4),
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
            add.widthAnchor.constraint(equalToConstant: 24),
            add.heightAnchor.constraint(equalToConstant: 24),
        ])
    }

    required init?(coder: NSCoder) { fatalError() }

    @objc private func tapped() { onAdd() }

    func show(_ workspace: Workspace, onAdd: @escaping () -> Void) {
        self.onAdd = onAdd
        let folder: Bool
        switch workspace.name {
        case .ungrouped: (title.stringValue, folder) = (L("rail.ungrouped"), false)
        case .bots: (title.stringValue, folder) = (L("rail.bots"), false)
        case .connector(let name): (title.stringValue, folder) = (name.capitalized, false)
        case .folder(let name): (title.stringValue, folder) = (name, true)
        }
        toolTip = folder ? workspace.repo : nil
        add.isHidden = !folder
        add.toolTip = L("rail.newHere", title.stringValue)
        add.setAccessibilityLabel(L("rail.newHere", title.stringValue))
    }
}
