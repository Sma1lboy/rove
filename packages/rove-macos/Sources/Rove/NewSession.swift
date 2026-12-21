import AppKit
import RoveKit

/// The New Session sheet: where, with what, and the first message.
final class NewSession: NSViewController, NSTextViewDelegate {
    private static var engines: [EngineChoice] = []

    private let store: DaemonStore
    private let done: (String) -> Void
    private var repos: [String]
    private let workspace = NSPopUpButton()
    private let engine = NSPopUpButton()
    private let model = NSPopUpButton()
    private let message = Composer()
    private let failure = NSTextField(wrappingLabelWithString: "")
    private let start = NSButton(title: L("new.start"), target: nil, action: nil)
    private let spinner = NSProgressIndicator()
    private var modelRow: NSGridRow?

    init(store: DaemonStore, repo: String?, done: @escaping (String) -> Void) {
        self.store = store
        self.done = done
        var seen = Set<String>()
        repos = SessionList.build(store.sessions).filter { if case .folder = $0.name { true } else { false } }.map(\.repo)
        if let repo { repos.insert(repo, at: 0) }
        repos = repos.filter { !$0.isEmpty && seen.insert($0).inserted }
        super.init(nibName: nil, bundle: nil)
        title = L("new.title")
    }

    required init?(coder: NSCoder) { fatalError() }

    override func loadView() {
        workspace.target = self
        workspace.action = #selector(pickedWorkspace)
        engine.target = self
        engine.action = #selector(pickedEngine)
        message.delegate = self
        message.onSubmit = { [weak self] in self?.submit() }
        let scroll = NSScrollView()
        scroll.documentView = message
        scroll.borderType = .bezelBorder
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true

        func label(_ key: String) -> NSTextField { NSTextField(labelWithString: L(key)) }
        let heading = NSTextField(labelWithString: L("new.title"))
        heading.font = .systemFont(ofSize: 15, weight: .semibold)
        let grid = NSGridView(views: [
            [label("new.workspace"), workspace], [label("new.engine"), engine], [label("new.model"), model],
        ])
        grid.column(at: 0).xPlacement = .trailing
        grid.rowAlignment = .firstBaseline
        grid.rowSpacing = 10
        grid.columnSpacing = 10
        modelRow = grid.row(at: 2)
        let hint = label("new.keys")
        hint.font = .systemFont(ofSize: 11)
        hint.textColor = .secondaryLabelColor
        failure.textColor = Theme.color("error")
        failure.isHidden = true
        let cancel = NSButton(title: L("new.cancel"), target: self, action: #selector(cancelOperation(_:)))
        cancel.keyEquivalent = "\u{1b}"
        start.target = self
        start.action = #selector(submit)
        start.keyEquivalent = "\r"
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isDisplayedWhenStopped = false
        let buttons = NSStackView(views: [hint, NSView(), spinner, cancel, start])
        let messageLabel = label("new.message")
        message.setAccessibilityLabel(L("new.message"))
        let stack = NSStackView(views: [heading, grid, messageLabel, scroll, failure, buttons])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.setCustomSpacing(16, after: heading)
        stack.setCustomSpacing(6, after: messageLabel)
        stack.edgeInsets = NSEdgeInsets(top: 20, left: 20, bottom: 20, right: 20)
        view = stack
        NSLayoutConstraint.activate([
            stack.widthAnchor.constraint(equalToConstant: 520),
            scroll.widthAnchor.constraint(equalTo: stack.widthAnchor, constant: -40),
            scroll.heightAnchor.constraint(equalToConstant: 120),
            buttons.widthAnchor.constraint(equalTo: scroll.widthAnchor),
            workspace.widthAnchor.constraint(greaterThanOrEqualToConstant: 260),
        ])
        fillWorkspaces()
        fillEngines()
        Task { [weak self, store] in
            guard let list = try? await store.engines() else { return }
            Self.engines = list
            self?.fillEngines()
        }
    }

    override func viewDidAppear() { view.window?.makeFirstResponder(message) }

    private func fillWorkspaces() {
        workspace.removeAllItems()
        for repo in repos {
            let item = NSMenuItem(title: (repo as NSString).lastPathComponent, action: nil, keyEquivalent: "")
            item.toolTip = repo
            item.representedObject = repo
            workspace.menu?.addItem(item)
        }
        if !repos.isEmpty { workspace.menu?.addItem(.separator()) }
        workspace.menu?.addItem(NSMenuItem(title: L("new.choose"), action: nil, keyEquivalent: ""))
        workspace.selectItem(at: 0)
        workspace.toolTip = repos.first
        start.isEnabled = !repos.isEmpty
    }

    @objc private func pickedWorkspace() {
        if let repo = workspace.selectedItem?.representedObject as? String { return workspace.toolTip = repo }
        let back = repos.firstIndex(of: workspace.toolTip ?? "") ?? 0
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.begin { [weak self] answer in
            guard let self else { return }
            guard answer == .OK, let path = panel.url?.path else { return workspace.selectItem(at: back) }
            repos.removeAll { $0 == path }
            repos.insert(path, at: 0)
            fillWorkspaces()
        }
    }

    private func fillEngines() {
        let picked = engine.selectedItem?.representedObject as? String
        engine.removeAllItems()
        engine.addItem(withTitle: L("new.defaultEngine"))
        for choice in Self.engines {
            let item = NSMenuItem(title: choice.name, action: nil, keyEquivalent: "")
            item.representedObject = choice.id
            engine.menu?.addItem(item)
            if choice.id == picked { engine.select(item) }
        }
        pickedEngine()
    }

    @objc private func pickedEngine() {
        let id = engine.selectedItem?.representedObject as? String
        let models = Self.engines.first { $0.id == id }?.models ?? []
        model.removeAllItems()
        model.addItem(withTitle: L("new.defaultEngine"))
        for choice in models {
            let item = NSMenuItem(title: choice.label, action: nil, keyEquivalent: "")
            item.representedObject = choice.id
            model.menu?.addItem(item)
        }
        modelRow?.isHidden = models.isEmpty
    }

    override func cancelOperation(_ sender: Any?) { dismiss(nil) }

    @objc private func submit() {
        guard start.isEnabled, let repo = workspace.selectedItem?.representedObject as? String else { return }
        busy(true)
        let engine = engine.selectedItem?.representedObject as? String
        let model = model.selectedItem?.representedObject as? String
        let text = message.string.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            do {
                let id = try await store.newSession(repo: repo, engine: engine, model: model, message: text)
                dismiss(nil)
                done(id)
            } catch {
                failure.stringValue = error.localizedDescription
                failure.isHidden = false
                busy(false)
            }
        }
    }

    private func busy(_ on: Bool) {
        start.isEnabled = !on
        message.isEditable = !on
        if on { spinner.startAnimation(nil) } else { spinner.stopAnimation(nil) }
    }
}

/// Return sends, Shift-Return breaks the line, as in Rove's other composers.
private final class Composer: NSTextView {
    var onSubmit: () -> Void = {}

    convenience init() {
        self.init(frame: NSRect(x: 0, y: 0, width: 460, height: 120))
        isRichText = false
        allowsUndo = true
        font = .systemFont(ofSize: 13)
        textContainerInset = NSSize(width: 4, height: 6)
        autoresizingMask = [.width]
        isVerticallyResizable = true
        isAutomaticQuoteSubstitutionEnabled = false
        isAutomaticDashSubstitutionEnabled = false
    }

    override func doCommand(by selector: Selector) {
        // An input method keeps Return for itself while it composes, so this one is a real Return.
        if selector == #selector(insertNewline(_:)) {
            if NSApp.currentEvent?.modifierFlags.contains(.shift) == true { insertNewlineIgnoringFieldEditor(nil) } else { onSubmit() }
        } else if selector == #selector(insertTab(_:)) {
            window?.selectNextKeyView(nil)
        } else if selector == #selector(insertBacktab(_:)) {
            window?.selectPreviousKeyView(nil)
        } else {
            super.doCommand(by: selector)
        }
    }

    override func didChangeText() {
        super.didChangeText()
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        guard string.isEmpty, !hasMarkedText() else { return }
        L("new.placeholder").draw(at: NSPoint(x: 9, y: 6), withAttributes: [
            .font: NSFont.systemFont(ofSize: 13), .foregroundColor: NSColor.placeholderTextColor,
        ])
    }
}
