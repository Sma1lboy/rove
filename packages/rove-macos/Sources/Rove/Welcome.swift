import AppKit
import RoveKit

/// What stands in the middle when there is no terminal to show: connecting, no sessions, or no Rove at all.
final class Welcome: NSViewController {
    var onNew: () -> Void = {}
    var onInstalled: () -> Void = {}
    var onAgain: () -> Void = {}

    private let heading = NSTextField(labelWithString: "")
    private let body = NSTextField(wrappingLabelWithString: "")
    private let main = NSButton(title: "", target: nil, action: nil)
    private let other = NSButton(title: L("setup.choose"), target: nil, action: nil)
    private let spinner = NSProgressIndicator()
    private let log = NSTextView()
    private let logScroll = NSScrollView()
    private var action: () -> Void = {}
    private var installing = false

    override func loadView() {
        heading.font = .systemFont(ofSize: 20, weight: .semibold)
        body.textColor = .secondaryLabelColor
        body.isSelectable = false
        main.controlSize = .large
        main.keyEquivalent = "\r"
        main.target = self
        main.action = #selector(tapped)
        other.controlSize = .large
        other.target = self
        other.action = #selector(choose)
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isDisplayedWhenStopped = false
        log.isEditable = false
        log.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
        log.textContainerInset = NSSize(width: 6, height: 6)
        log.autoresizingMask = [.width]
        logScroll.documentView = log
        logScroll.hasVerticalScroller = true
        logScroll.borderType = .bezelBorder
        let buttons = NSStackView(views: [main, other, spinner])
        buttons.spacing = 12
        let stack = NSStackView(views: [heading, body, buttons, logScroll])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.setCustomSpacing(20, after: body)
        stack.setCustomSpacing(20, after: buttons)
        stack.translatesAutoresizingMaskIntoConstraints = false
        let root = NSView()
        root.addSubview(stack)
        let width = stack.widthAnchor.constraint(equalToConstant: 460)
        width.priority = .defaultHigh
        NSLayoutConstraint.activate([
            width,
            stack.centerXAnchor.constraint(equalTo: root.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: root.centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: root.leadingAnchor, constant: 24),
            logScroll.widthAnchor.constraint(equalTo: stack.widthAnchor),
            logScroll.heightAnchor.constraint(equalToConstant: 160),
        ])
        view = root
    }

    private func show(_ title: String, _ text: String = "", button: String? = nil, wait: Bool = false,
                      setup: Bool = false, action: @escaping () -> Void = {}) {
        loadViewIfNeeded()
        heading.stringValue = title
        body.stringValue = text
        body.isHidden = text.isEmpty
        main.title = button ?? ""
        main.isHidden = button == nil
        main.isEnabled = !wait
        other.isHidden = !setup
        other.isEnabled = !wait
        logScroll.isHidden = !setup || log.string.isEmpty
        if wait { spinner.startAnimation(nil) } else { spinner.stopAnimation(nil) }
        self.action = action
    }

    func show(_ phase: DaemonStore.Phase) {
        switch phase {
        case .connecting: show(L("link.connecting"), wait: true)
        case .starting: show(L("link.starting"), wait: true)
        case .slow: show(L("link.slow"), L("link.slowHint"), button: L("setup.again")) { [weak self] in self?.onAgain() }
        case .refused(let why): show(L("state.error"), why)
        case .online: show(L("rail.none"), L("rail.noneHint"), button: L("menu.newSession")) { [weak self] in self?.onNew() }
        case .notInstalled: if !installing { offerInstall(L("setup.body")) }
        }
    }

    private func offerInstall(_ text: String, again: Bool = false) {
        show(L("setup.title"), text, button: L(again ? "setup.again" : "setup.install"), setup: true) { [weak self] in self?.install() }
    }

    private func install() {
        installing = true
        log.string = "$ \(Program.installCommand)\n"
        show(L("setup.busy"), L("setup.body"), button: L("setup.install"), wait: true, setup: true)
        Program.install(line: { [weak self] text in
            guard let log = self?.log else { return }
            log.textStorage?.append(NSAttributedString(string: text, attributes: [
                .font: NSFont.monospacedSystemFont(ofSize: 11, weight: .regular), .foregroundColor: NSColor.textColor,
            ]))
            log.scrollToEndOfDocument(nil)
        }, done: { [weak self] code in
            guard let self else { return }
            installing = false
            guard code == 0 else { return offerInstall(L("setup.failed", String(code)), again: true) }
            Task {
                let found = await Task.detached { Program.find() }.value
                if found != nil { self.onInstalled() } else { self.offerInstall(L("setup.lost"), again: true) }
            }
        })
    }

    @objc private func tapped() { action() }

    @objc func choose() {
        let panel = NSOpenPanel()
        panel.showsHiddenFiles = true
        panel.begin { [weak self] answer in
            guard answer == .OK, let path = panel.url?.path else { return }
            Program.choose(path)
            self?.onInstalled()
        }
    }
}
