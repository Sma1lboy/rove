import AppKit
import GhosttyTerminal
import RoveKit

/// The middle: one Ghostty surface fed straight from the PTY host. Switching sessions replays into the same surface.
final class TerminalPane: NSViewController, TerminalSurfaceOpenURLDelegate, TerminalSurfaceLifecycleDelegate {
    var onReopen: (PtyLink.Target) -> Void = { _ in }
    var onReturnKey: (PtyLink.Target) -> Void = { _ in }

    let terminal = Screen(frame: .zero)
    private let link: PtyLink
    private let session: InMemoryTerminalSession
    private let strip = Strip()
    private(set) var target: PtyLink.Target?
    private(set) var state: PtyLink.State = .opening

    private static let controller = TerminalController(theme: Theme.terminal) { builder in
        // The menu bar owns the shortcuts. What stays is how a Mac moves in a line of text.
        builder.withCustom("keybind", "clear")
        builder.withCustom("keybind", "super+left=text:\\x01")
        builder.withCustom("keybind", "super+right=text:\\x05")
        builder.withCustom("keybind", "super+backspace=text:\\x15")
        builder.withCustom("keybind", "alt+left=esc:b")
        builder.withCustom("keybind", "alt+right=esc:f")
        builder.withCustom("macos-option-as-alt", "left")
        // Copying is ⌘C's job on a Mac; selecting leaves the clipboard alone.
        builder.withCustom("copy-on-select", "false")
        // As in Rove Desktop. With protection on, a paste of several lines into a plain shell is dropped without a word.
        builder.withCustom("clipboard-paste-protection", "false")
        builder.withCustom("clipboard-read", "deny")
        builder.withCustom("clipboard-write", "allow")
        builder.withFontSize(13)
        builder.withWindowPaddingX(12)
        builder.withWindowPaddingY(8)
    }

    init() {
        let link = PtyLink(colors: Theme.ptyColors(dark: NSApp.effectiveAppearance.isDark))
        self.link = link
        let typed = Typed()
        session = InMemoryTerminalSession(
            write: { data in
                link.write(data)
                if data == Data([13]) { DispatchQueue.main.async { MainActor.assumeIsolated { typed.onReturn() } } }
            },
            resize: { link.resize(cols: Int($0.columns), rows: Int($0.rows)) },
            suppressesPixelOnlyResizes: true)
        super.init(nibName: nil, bundle: nil)
        typed.onReturn = { [weak self] in
            guard let self, let target else { return }
            onReturnKey(target)
        }
        session.setOutputBacklogHandler(highWater: 4 << 20, lowWater: 1 << 20) { link.setPaused($0) }
        link.onReset = { [session] screen in
            session.discardPendingOutput()
            session.receiveReplay(Data("\u{1b}c".utf8) + screen)
        }
        terminal.read = { [session] in session.readViewportText() }
        link.onOutput = { [session, weak terminal] in
            session.receive($0)
            if NSWorkspace.shared.isVoiceOverEnabled { DispatchQueue.main.async { MainActor.assumeIsolated { terminal?.outputArrived() } } }
        }
        link.onState = { [weak self] target, state in
            DispatchQueue.main.async { MainActor.assumeIsolated { self?.became(target, state) } }
        }
    }

    required init?(coder: NSCoder) { fatalError() }

    private final class Typed: @unchecked Sendable {
        @MainActor var onReturn: () -> Void = {}
    }

    override func loadView() {
        terminal.delegate = self
        terminal.controller = Self.controller
        terminal.configuration = TerminalSurfaceOptions(backend: .inMemory(session))
        let root = Backdrop()
        root.onAppearance = { [link] dark in link.setColors(Theme.ptyColors(dark: dark)) }
        let stack = NSStackView(views: [terminal, strip])
        stack.orientation = .vertical
        stack.spacing = 0
        stack.translatesAutoresizingMaskIntoConstraints = false
        root.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: root.safeAreaLayoutGuide.topAnchor),
            stack.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            stack.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            strip.widthAnchor.constraint(equalTo: stack.widthAnchor),
            terminal.widthAnchor.constraint(equalTo: stack.widthAnchor),
        ])
        strip.isHidden = true
        view = root
    }

    func show(_ next: PtyLink.Target?) {
        target = next
        state = .opening
        strip.isHidden = true
        link.show(next)
    }

    /// The daemon says the tab runs again: attach to it.
    func processAppeared() {
        switch state {
        case .ended, .missing: show(target)
        default: break
        }
    }

    func focus() { terminal.acquireProgrammaticFocus() }

    func perform(_ action: String) { terminal.performBindingAction(action) }

    private func became(_ target: PtyLink.Target, _ next: PtyLink.State) {
        guard target == self.target else { return }
        state = next
        let reopen = (L("term.reopen"), { [weak self] in
            self?.strip.show(L("launch.starting"))
            self?.onReopen(target)
        })
        switch next {
        case .opening: break
        case .live: strip.isHidden = true
        case .reconnecting: strip.show(L("term.reconnecting"))
        case .ended(let restored): strip.show(L(restored ? "term.restored" : "term.ended"), reopen)
        case .missing: strip.show(L("term.missing"), reopen)
        }
    }

    func say(_ text: String) { strip.show(text, (L("term.reopen"), { [weak self] in
        guard let self, let target else { return }
        onReopen(target)
    })) }

    func terminalDidAttachSurface(_ surface: TerminalSurface) { terminal.matchFocusToWindow() }
    func terminalDidDetachSurface() {}

    func terminalDidRequestOpenURL(_ url: String, kind: TerminalOpenURLKind) {
        // Text on screen is the engine's, not the user's: only plain web and mail links open.
        guard let url = URL(string: url), ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") else { return }
        NSWorkspace.shared.open(url)
    }
}

/// The terminal's own background behind it, so a resize never shows a seam.
private final class Backdrop: NSView {
    var onAppearance: (Bool) -> Void = { _ in }
    override var wantsUpdateLayer: Bool { true }
    override func updateLayer() { layer?.backgroundColor = Theme.color("background").cgColor }
    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        needsDisplay = true
        onAppearance(effectiveAppearance.isDark)
    }
}

/// One line under the terminal for what the terminal itself cannot say.
private final class Strip: NSView {
    private let text = NSTextField(labelWithString: "")
    private let button = NSButton(title: "", target: nil, action: nil)
    private var action: () -> Void = {}

    init() {
        super.init(frame: .zero)
        let line = NSBox()
        line.boxType = .separator
        text.textColor = .secondaryLabelColor
        text.lineBreakMode = .byTruncatingTail
        text.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        button.bezelStyle = .rounded
        button.target = self
        button.action = #selector(tapped)
        let row = NSStackView(views: [text, NSView(), button])
        for view in [line, row] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }
        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: 44),
            line.topAnchor.constraint(equalTo: topAnchor),
            line.leadingAnchor.constraint(equalTo: leadingAnchor),
            line.trailingAnchor.constraint(equalTo: trailingAnchor),
            row.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            row.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            row.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) { fatalError() }
    @objc private func tapped() { action() }

    func show(_ message: String, _ offer: (String, () -> Void)? = nil) {
        text.stringValue = message
        text.toolTip = message
        button.isHidden = offer == nil
        button.title = offer?.0 ?? ""
        action = offer?.1 ?? {}
        isHidden = false
    }
}
